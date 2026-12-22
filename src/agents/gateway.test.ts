import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createFakeGateway } from './fake-gateway.js'
import {
  createModelGateway,
  createUnconfiguredGateway,
  loadGatewayConfig,
  ModelGatewayError,
  type ModelUsage,
  tierOf,
} from './gateway.js'

const schema = z.object({ verdict: z.enum(['yes', 'no']), reasons: z.array(z.string()) })

function messagesFetch(text: string, stopReason = 'end_turn') {
  const requests: { url: string; headers: Headers; body: Record<string, unknown> }[] = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    })
    return new Response(
      JSON.stringify({
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'anthropic/claude-opus-5.5',
        content: text ? [{ type: 'text', text }] : [],
        stop_reason: stopReason,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 5 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    )
  }) as typeof fetch
  return { fetcher, requests }
}

function streamFetch(texts: string[], stopReason = 'end_turn') {
  const bodies: Record<string, unknown>[] = []
  const event = (type: string, data: Record<string, unknown>) =>
    `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`
  const fetcher = (async (_input: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)))
    const sse = [
      event('message_start', {
        message: {
          id: 'msg_stream',
          type: 'message',
          role: 'assistant',
          model: 'anthropic/test-voice',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 0 },
        },
      }),
      ...(texts.length > 0
        ? [
            event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
            ...texts.map((text) =>
              event('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }),
            ),
            event('content_block_stop', { index: 0 }),
          ]
        : []),
      event('message_delta', {
        delta: { stop_reason: stopReason, stop_sequence: null },
        usage: { output_tokens: 300 },
      }),
      event('message_stop', {}),
    ].join('')
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }) as typeof fetch
  return { fetcher, bodies }
}

const config = {
  apiKey: 'test-key',
  baseUrl: 'https://gateway.example.com',
  model: 'anthropic/test-model',
  standardModel: 'anthropic/test-standard',
  lightModel: 'anthropic/test-light',
  voiceModel: 'anthropic/test-voice',
}

describe('model gateway', () => {
  it('streams the voice reply without thinking so short replies are never empty', async () => {
    const { fetcher, bodies } = streamFetch(['Agora ', 'não.'])
    const gateway = createModelGateway(config, { fetch: fetcher })
    let text = ''
    for await (const part of gateway.stream({
      feature: 'test.voice',
      system: 'You are on the phone.',
      messages: [{ role: 'user', content: 'Oi' }],
      maxTokens: 300,
    })) {
      text += part
    }
    expect(text).toBe('Agora não.')
    expect(bodies[0]).toMatchObject({
      max_tokens: 300,
      stream: true,
      thinking: { type: 'disabled' },
      output_config: { effort: 'low' },
    })
  })

  it('fails with the stop reason when the voice reply has no text', async () => {
    const { fetcher } = streamFetch([], 'max_tokens')
    const gateway = createModelGateway(config, { fetch: fetcher })
    const run = async () => {
      for await (const _ of gateway.stream({
        feature: 'test.voice',
        system: 'You are on the phone.',
        messages: [{ role: 'user', content: 'Oi' }],
      })) {
      }
    }
    await expect(run()).rejects.toThrow('test.voice: the model said nothing (max_tokens)')
  })

  it('hands over each finished field while the structured answer is written', async () => {
    const { fetcher, bodies } = streamFetch(['{"verdict": "y', 'es", "reas', 'ons": ["fits"]}'])
    const gateway = createModelGateway(config, { fetch: fetcher })
    const seen: [string, unknown][] = []
    const answer = await gateway.generateEntries?.(
      { feature: 'test.entries', system: 's', prompt: 'p', schema },
      (key, value) => seen.push([key, value]),
    )
    expect(answer).toEqual({ verdict: 'yes', reasons: ['fits'] })
    expect(seen).toEqual([
      ['verdict', 'yes'],
      ['reasons', ['fits']],
    ])
    expect(bodies[0]).toMatchObject({ stream: true, output_config: { format: { type: 'json_schema' } } })
  })

  it('fails the streamed structured answer like the whole one', async () => {
    const { fetcher } = streamFetch(['{"verdict": "maybe"}'])
    const gateway = createModelGateway(config, { fetch: fetcher })
    await expect(
      gateway.generateEntries?.({ feature: 'f', system: 's', prompt: 'p', schema }, () => {}),
    ).rejects.toMatchObject({ code: 'invalid_output' })
  })

  it('sends the prompt with a JSON schema and returns the validated answer', async () => {
    const { fetcher, requests } = messagesFetch(JSON.stringify({ verdict: 'yes', reasons: ['fits'] }))
    const gateway = createModelGateway(config, { fetch: fetcher })
    const answer = await gateway.generate({
      feature: 'test.feature',
      system: 'You judge things.',
      prompt: 'Judge this.',
      schema,
      effort: 'low',
    })
    expect(answer).toEqual({ verdict: 'yes', reasons: ['fits'] })
    const request = requests[0]
    expect(request?.url).toBe('https://gateway.example.com/v1/messages')
    expect(request?.headers.get('authorization')).toBe('Bearer test-key')
    expect(request?.body).toMatchObject({
      model: 'anthropic/test-model',
      system: [{ type: 'text', text: 'You judge things.', cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: 'Judge this.' }],
      output_config: { effort: 'low', format: { type: 'json_schema' } },
    })
  })

  it('picks the model by tier, keeps the deep model for unknown features and reports the usage', async () => {
    const { fetcher, requests } = messagesFetch(JSON.stringify({ verdict: 'yes', reasons: [] }))
    const usage: ModelUsage[] = []
    const gateway = createModelGateway(config, { fetch: fetcher, onUsage: (entry) => usage.push(entry) })
    await gateway.generate({ feature: 'slack.request_kind', system: 's', prompt: 'p', schema })
    await gateway.generate({ feature: 'flow_plan', system: 's', prompt: 'p', schema })
    await gateway.generate({ feature: 'something.new', system: 's', prompt: 'p', schema })
    await gateway.generate({ feature: 'flow_plan', tier: 'deep', system: 's', prompt: 'p', schema })
    expect(requests.map((request) => request.body.model)).toEqual([
      'anthropic/test-light',
      'anthropic/test-standard',
      'anthropic/test-model',
      'anthropic/test-model',
    ])
    expect(usage[0]).toEqual({
      feature: 'slack.request_kind',
      model: 'anthropic/test-light',
      inputTokens: 10,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 5,
    })
    expect(tierOf({ feature: 'conversations_judge_conduct' })).toBe('deep')
  })

  it('sends files before the prompt, a PDF as a document and a photo as an image', async () => {
    const { fetcher, requests } = messagesFetch(JSON.stringify({ verdict: 'yes', reasons: ['readable'] }))
    const gateway = createModelGateway(config, { fetch: fetcher })
    await gateway.generate({
      feature: 'test.files',
      system: 's',
      prompt: 'Read these.',
      schema,
      files: [
        { mediaType: 'application/pdf', data: 'JVBERg==' },
        { mediaType: 'image/png', data: 'iVBORw==' },
      ],
    })
    expect(requests[0]?.body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'JVBERg==' } },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'iVBORw==' } },
          { type: 'text', text: 'Read these.' },
        ],
      },
    ])
  })

  it('fails with a typed error when the answer breaks the schema', async () => {
    const { fetcher } = messagesFetch(JSON.stringify({ verdict: 'maybe', reasons: [] }))
    const gateway = createModelGateway(config, { fetch: fetcher })
    await expect(gateway.generate({ feature: 'f', system: 's', prompt: 'p', schema })).rejects.toMatchObject({
      code: 'invalid_output',
    })
  })

  it('fails with a typed error when the model declines or runs out of tokens', async () => {
    const refused = createModelGateway(config, { fetch: messagesFetch('', 'refusal').fetcher })
    await expect(refused.generate({ feature: 'f', system: 's', prompt: 'p', schema })).rejects.toMatchObject({
      code: 'refused',
    })
    const truncated = createModelGateway(config, {
      fetch: messagesFetch('{"verdict":', 'max_tokens').fetcher,
    })
    await expect(
      truncated.generate({ feature: 'f', system: 's', prompt: 'p', schema }),
    ).rejects.toMatchObject({
      code: 'truncated',
    })
  })

  it('reads its configuration from the environment and stays off without a key', async () => {
    expect(loadGatewayConfig({})).toBeUndefined()
    expect(loadGatewayConfig({ AI_GATEWAY_API_KEY: 'k' })).toEqual({
      apiKey: 'k',
      baseUrl: 'https://ai-gateway.vercel.sh',
      model: 'anthropic/claude-opus-5.5',
      standardModel: 'anthropic/claude-sonnet-5.5',
      lightModel: 'anthropic/claude-haiku-5.5',
      voiceModel: 'anthropic/claude-haiku-5.5',
    })
    expect(loadGatewayConfig({ AI_GATEWAY_API_KEY: 'k', AI_MODEL: 'anthropic/other' })?.model).toBe(
      'anthropic/other',
    )
    const off = createUnconfiguredGateway()
    await expect(off.generate({ feature: 'f', system: 's', prompt: 'p', schema })).rejects.toBeInstanceOf(
      ModelGatewayError,
    )
    const turns = off.stream({ feature: 'f', system: 's', messages: [{ role: 'user', content: 'oi' }] })
    await expect(turns[Symbol.asyncIterator]().next()).rejects.toBeInstanceOf(ModelGatewayError)
  })
})

describe('fake gateway', () => {
  it('answers by feature, validates with the schema and keeps the calls', async () => {
    const fake = createFakeGateway({ a: { verdict: 'no', reasons: [] } })
    fake.answer('b', (call: { prompt: string }) => ({ verdict: 'yes', reasons: [call.prompt] }))
    expect(await fake.generate({ feature: 'a', system: 's', prompt: 'p', schema })).toEqual({
      verdict: 'no',
      reasons: [],
    })
    expect((await fake.generate({ feature: 'b', system: 's', prompt: 'hello', schema })).reasons).toEqual([
      'hello',
    ])
    await expect(fake.generate({ feature: 'c', system: 's', prompt: 'p', schema })).rejects.toThrow(
      'no fake answer',
    )
    expect(fake.calls.map((call) => call.feature)).toEqual(['a', 'b', 'c'])
  })

  it('hands over the fields of the answer one by one', async () => {
    const fake = createFakeGateway({ a: { verdict: 'yes', reasons: ['x'] } })
    const seen: string[] = []
    const answer = await fake.generateEntries?.({ feature: 'a', system: 's', prompt: 'p', schema }, (key) =>
      seen.push(key),
    )
    expect(answer).toEqual({ verdict: 'yes', reasons: ['x'] })
    expect(seen).toEqual(['verdict', 'reasons'])
  })
})

describe('web search results', () => {
  it('reports the pages the search answered and skips a failed search', async () => {
    const results: unknown[] = []
    const fetcher = (async () =>
      new Response(
        JSON.stringify({
          id: 'msg_test',
          type: 'message',
          role: 'assistant',
          model: 'anthropic/test',
          content: [
            {
              type: 'web_search_tool_result',
              tool_use_id: 'a',
              content: [
                {
                  type: 'web_search_result',
                  url: 'https://news.example/1',
                  title: 'One',
                  page_age: 'May 1, 2026',
                  encrypted_content: 'x',
                },
                { type: 'web_search_result', url: 'https://news.example/2', title: 'Two', page_age: null },
              ],
            },
            {
              type: 'web_search_tool_result',
              tool_use_id: 'b',
              content: { type: 'web_search_tool_result_error', error_code: 'unavailable' },
            },
            { type: 'text', text: '{"verdict":"yes","reasons":[]}' },
          ],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 5 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as typeof fetch
    const gateway = createModelGateway(loadGatewayConfig({ AI_GATEWAY_API_KEY: 'key' }) as never, {
      fetch: fetcher,
      onUsage: () => {},
    })
    await gateway.generate({
      feature: 'employer_brand_search',
      system: 's',
      prompt: 'p',
      schema,
      webSearches: 2,
      onWebResults: (found) => results.push(...found),
    })
    expect(results).toEqual([
      { url: 'https://news.example/1', title: 'One', age: 'May 1, 2026' },
      { url: 'https://news.example/2', title: 'Two', age: null },
    ])
  })
})
