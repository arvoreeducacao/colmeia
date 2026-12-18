import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { flowAnchors, flowDefinitionSchema } from '../../../../src/flows/model.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { AgentsBody } from './agents-page.js'
import { createTemplate, publishTemplate, SendError, saveDraft, testTemplate } from './api.js'
import { addStep, changeStep, dayText, definitionProblems, removeStep, stepExtras } from './definition.js'
import {
  exampleTemplateIds,
  suggestionsExample,
  templateExample,
  templateListExample,
  testExample,
} from './example-data.js'
import { feature } from './feature.js'
import { exampleLaunches } from './launches-api.js'
import { messages } from './messages.js'
import { FlowTemplatesLoading, TemplateEditorLoading } from './settings-loading.js'
import { firstTemplate, TemplateNav } from './settings-page.js'
import { addCopy, LEAVE_MS, removeCopy, SlackChannelsView } from './slack-channels.js'
import {
  addSlackChannel,
  exampleSlackChannels,
  joinSlackChannels,
  removeSlackChannel,
  type SlackChannels,
  slackChannelsSchema,
  waitingChannels,
} from './slack-channels-api.js'
import { StepsTable } from './step-editor.js'
import { TemplateEditorView, TestResults } from './template-editor.js'

const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const actions = templateListExample().kinds.find((group) => group.kind === 'admission')?.actions ?? []

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('settings', () => {
  it('shows the settings entry only to the people team and admins, with the flow templates tab', () => {
    const html = renderSignedIn('/settings/flows', peopleTeam, [feature])
    expect(html).toContain('href="/settings"')
    expect(html).toContain('<h1>Configurações</h1>')
    expect(html).toContain('href="/settings/flows"')
    expect(html).not.toContain('Conexões')
    const employee: Session = { ...fixtureSession, roles: ['employee'] }
    expect(renderSignedIn('/settings/flows', employee, [feature])).not.toContain('href="/settings"')
  })

  it('lists the templates by flow with the open requests and the empty flows', () => {
    const list = templateListExample()
    expect(firstTemplate(list)).toBe(exampleTemplateIds.clt)
    const html = renderToStaticMarkup(
      <TemplateNav list={list} selected={exampleTemplateIds.clt} onSelect={() => {}} />,
    )
    expect(html).toContain('Admissão')
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('2 pedidos abertos')
    expect(html).toContain('Nenhum modelo')
  })

  it('says when each step happens counted from the anchor', () => {
    expect(dayText({ day: 0, until: false })).toBe('Dia 0')
    expect(dayText({ day: 4, until: false })).toBe('Dia 4')
    expect(dayText({ day: -1, until: true })).toBe('Até 1 dia antes')
    expect(dayText({ day: -30, until: true })).toBe('Até 30 dias antes')
    expect(dayText({ day: 10, until: true })).toBe('Até dia 10')
  })

  it('draws the steps with who does each one and where a person approves', () => {
    const definition = templateExample(exampleTemplateIds.clt).versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    const html = renderToStaticMarkup(
      <StepsTable
        steps={definition.steps}
        actions={actions}
        open={null}
        onOpen={() => {}}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
      />,
    )
    expect(html).toContain('Cadastro da pessoa')
    expect(html).toContain('Até 30 dias antes')
    expect(html).toContain('Gente aprova')
    expect(html).toContain('pede 7 documentos')
    expect(html).toContain('marca 8 reuniões')
    expect(stepExtras({ collects: [], meetings: [] })).toEqual([])
  })

  it('opens the step form with the shared controls', () => {
    const definition = templateExample(exampleTemplateIds.clt).versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    const html = renderToStaticMarkup(
      <StepsTable
        steps={definition.steps}
        actions={actions}
        open="record"
        onOpen={() => {}}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
      />,
    )
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('Propor o cadastro')
    expect(html).toContain('Quem aprova')
    expect(html).toContain('Pode ser feita até esse dia')
    expect(html).not.toMatch(/<select(?![^>]*aria-hidden="true")|type="checkbox"/)
  })

  it('edits, adds and removes steps and keeps the definition valid for the server', () => {
    const definition = templateExample(exampleTemplateIds.offboarding).versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    const added = addStep(definition)
    expect(added.steps).toHaveLength(4)
    expect(added.steps.at(-1)?.key).toBe('step_4')
    expect(flowDefinitionSchema.safeParse(added).success).toBe(true)
    const agent = changeStep(added, 'step_4', { owner: 'agent' })
    expect(definitionProblems(agent)).toEqual(['step_4'])
    expect(definitionProblems(changeStep(agent, 'step_4', { owner: 'person' }))).toEqual([])
    expect(definitionProblems(changeStep(added, 'step_4', { day: 400 }))).toEqual(['step_4'])
    expect(removeStep(added, 'step_4').steps).toHaveLength(3)
  })

  it('names every anchor the model supports in the rules', () => {
    const base = templateExample(exampleTemplateIds.offboarding)
    for (const anchor of flowAnchors) {
      const latest = base.versions.at(-1)
      if (!latest) throw new Error('example template without versions')
      const template = { ...base, versions: [{ ...latest, definition: { ...latest.definition, anchor } }] }
      const html = inRouter(<TemplateEditorView template={template} actions={[]} onSaved={() => {}} />)
      expect(html).toContain(`<span class="e-select-value">${messages.rules.anchors[anchor]}</span>`)
    }
    expect(messages.rules.anchors.end_date).toBe('do último dia')
  })

  it('shows the version, the rules and the publish button of a template', () => {
    const html = inRouter(
      <TemplateEditorView
        template={templateExample(exampleTemplateIds.offboarding)}
        actions={[]}
        onSaved={() => {}}
      />,
    )
    expect(html).toContain('rascunho v1')
    expect(html).toContain('A IA lê 2 documentos')
    expect(html).toContain('Testar nos últimos 4')
    expect(html).toContain('Publicar')
    expect(html).toContain('Começa com')
    expect(html).toContain('Aprova o plano')
    expect(html).toContain('value="Gente"')
    const published = inRouter(
      <TemplateEditorView
        template={templateExample(exampleTemplateIds.clt)}
        actions={actions}
        onSaved={() => {}}
      />,
    )
    expect(published).toContain('v2 publicada')
    expect(published).toMatch(/<button[^>]*disabled=""[^>]*>Publicar<\/button>/)
  })

  it('opens the documents for editing when a link points to one', () => {
    const template = templateExample(exampleTemplateIds.offboarding)
    const title = template.versions[0]?.definition.documents[0]?.title ?? ''
    const closed = inRouter(<TemplateEditorView template={template} actions={[]} onSaved={() => {}} />)
    expect(closed).not.toContain('<textarea')
    const html = inRouter(
      <TemplateEditorView template={template} actions={[]} onSaved={() => {}} focusDocument={title} />,
    )
    expect(html).toContain('O que a IA lê neste fluxo')
    expect(html.match(/<textarea/g)).toHaveLength(2)
    expect(html).toContain(`>${title}</label>`)
  })

  it('reports the test of the draft on past requests', () => {
    const html = renderToStaticMarkup(<TestResults tests={testExample()} onClose={() => {}} />)
    expect(html).toContain('Teste nos últimos pedidos')
    expect(html).toContain('Admissão · Aurora Lins')
    expect(renderToStaticMarkup(<TestResults tests={[]} onClose={() => {}} />)).toContain(
      'Ainda não há pedidos deste fluxo para testar.',
    )
  })

  it('keeps the example suggestions valid for the server', () => {
    const [suggestion] = suggestionsExample(exampleTemplateIds.clt)
    expect(flowDefinitionSchema.safeParse(suggestion?.definition).success).toBe(true)
  })
})

describe('settings loading', () => {
  it('draws the template list with every flow kind beside the editor bones', () => {
    const html = renderToStaticMarkup(<FlowTemplatesLoading />)
    expect(html).toContain('role="status"')
    expect(html).toContain('class="sg-side"')
    for (const kind of ['Contratação', 'Admissão', 'Desligamento']) expect(html).toContain(kind)
    expect(html).toContain('sg-bones-step')
    expect(html).not.toContain('sk-table')
  })

  it('draws the editor in the shape of the rules and the steps', () => {
    const html = renderToStaticMarkup(<TemplateEditorLoading />)
    expect(html).toContain('Carregando o modelo')
    expect(html.match(/sg-bones-field/g)).toHaveLength(4)
    expect(html.match(/sg-bones-step"/g)).toHaveLength(6)
  })
})

describe('settings client', () => {
  it('calls the flow template routes', async () => {
    const calls: { url: string; method: string; body: string }[] = []
    const template = templateExample(exampleTemplateIds.offboarding)
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? 'GET', body: String(init.body) })
      const body = url.endsWith('/test') ? { tests: testExample() } : template
      return new Response(JSON.stringify(body), { status: 200 })
    }) as unknown as typeof fetch
    const definition = template.versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    await createTemplate({ kind: 'offboarding', name: 'Pedido da pessoa', from: null }, fetcher)
    await saveDraft(template.id, definition, fetcher)
    await publishTemplate(template.id, fetcher)
    await testTemplate(template.id, 4, fetcher)
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'POST /api/flows/templates',
      `PUT /api/flows/templates/${template.id}/draft`,
      `POST /api/flows/templates/${template.id}/publish`,
      `POST /api/flows/templates/${template.id}/test`,
    ])
    expect(JSON.parse(calls[1]?.body ?? '{}').definition.steps).toHaveLength(3)
    expect(JSON.parse(calls[3]?.body ?? '{}')).toEqual({ limit: 4 })
  })

  it('keeps the error code the server answers', async () => {
    const fetcher = (async () =>
      new Response(JSON.stringify({ error: 'unknown_action' }), { status: 422 })) as unknown as typeof fetch
    const failure = await publishTemplate('x', fetcher).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(SendError)
    expect((failure as SendError).code).toBe('unknown_action')
  })
})

describe('agent launches', () => {
  it('lists the four agents off by default, each with what it does and never does', () => {
    const launches = exampleLaunches().map((launch) => ({ ...launch, enabled: false, changedAt: null }))
    const html = renderToStaticMarkup(<AgentsBody launches={launches} onSaved={() => {}} />)
    expect(html).toContain('Lembrete de 1:1 pela agenda')
    expect(html).toContain('Feedback entre pessoas')
    expect(html).toContain('Check-in semanal')
    expect(html).toContain('Leitura do clima por outros sinais')
    expect(html.match(/>Desligado</g)).toHaveLength(4)
    expect(html).toContain('Regras de Check-in semanal')
    expect(html).toContain('só para leitura')
    expect(html).not.toContain('o agente')
  })
})

describe('slack channels of the climate reading', () => {
  const same = async () => exampleSlackChannels()
  const view = (data: SlackChannels, enabled: boolean) =>
    renderToStaticMarkup(
      <SlackChannelsView data={data} enabled={enabled} onAdd={same} onRemove={same} onChange={() => {}} />,
    )

  it('lists the channels Gente added, with a way to take each one out', () => {
    const data = exampleSlackChannels()
    expect(slackChannelsSchema.safeParse(data).success).toBe(true)
    const html = view(data, false)
    expect(html).toContain('Canais do Slack que a leitura lê')
    expect(html).toContain('vendas')
    expect(html).toContain('32 pessoas')
    expect(html).toContain('aria-label="Tirar #vendas da leitura"')
    expect(html).toContain('Adicionar canal')
    expect(html).not.toContain('produto')
  })

  it('says a saved channel waits for the reading to be on, and only that one', () => {
    const data = exampleSlackChannels()
    const joined = {
      ...data,
      channels: data.channels.map((channel, index) => ({
        ...channel,
        joinedAt: index === 0 ? '2027-03-01T13:00:00.000Z' : null,
      })),
    }
    expect(view(joined, true).match(/entra quando a leitura for ligada/g)).toHaveLength(1)
    expect(waitingChannels(joined).map((channel) => channel.name)).toEqual(['atendimento'])
  })

  it('starts with no channel, says when the reading uses Slack and offers to add one right below', () => {
    const html = view(
      { available: true, enabled: false, channels: [], options: exampleSlackChannels().options },
      false,
    )
    expect(html).toContain('Nenhum canal ainda. A leitura usa o Slack depois que Gente adicionar um canal.')
    expect(html.indexOf('Nenhum canal ainda.')).toBeLessThan(html.indexOf('Adicionar canal'))
  })

  it('asks before adding: joining now with the reading on, saving only with it off', () => {
    expect(addCopy('vendas', true)).toEqual({
      title: 'Adicionar #vendas à leitura?',
      text: 'Todo mundo em #vendas vai ver a mensagem "Colmeia entrou no canal".',
      action: 'Adicionar e entrar',
    })
    const later = addCopy('vendas', false)
    expect(later.action).toBe('Adicionar')
    expect(later.text).toContain('quando a leitura for ligada')
  })

  it('asks before taking a channel out and lets the row leave in 300 ms', () => {
    expect(removeCopy('vendas', true)).toEqual({
      title: 'Tirar #vendas?',
      text: 'A Colmeia sai do canal e todos veem a saída.',
      action: 'Tirar',
    })
    expect(removeCopy('vendas', false).text).not.toContain('todos veem')
    expect(LEAVE_MS).toBe(300)
  })

  it('lists the channels Colmeia will join when Gente turns the reading on', () => {
    expect(messages.agents.turnOn.text).toContain('"Colmeia entrou no canal"')
    expect(messages.agents.turnOn.yes).toBe('Ligar e entrar')
  })

  it('adds, takes out and joins channels through the reading', async () => {
    const calls: { url: string; method: string; body?: string }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body as string | undefined })
      return Response.json({ available: true, enabled: true, channels: [], options: [] })
    }) as unknown as typeof fetch
    await addSlackChannel('C0EXAMPLE03', fetcher)
    await removeSlackChannel('C0EXAMPLE03', fetcher)
    await joinSlackChannels(fetcher)
    expect(calls).toEqual([
      {
        url: '/api/pulse/signals/slack-channels',
        method: 'POST',
        body: JSON.stringify({ channelId: 'C0EXAMPLE03' }),
      },
      { url: '/api/pulse/signals/slack-channels/C0EXAMPLE03', method: 'DELETE', body: undefined },
      { url: '/api/pulse/signals/slack-channels/join', method: 'POST', body: undefined },
    ])
  })
})
