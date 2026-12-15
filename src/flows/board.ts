import { z } from 'zod'

export type BoardCard = { board: string; title: string; description: string }

export type RequestBoard = {
  open(card: BoardCard): Promise<{ id: string }>
  note(cardId: string, text: string): Promise<void>
  close(cardId: string, resolution: 'resolved' | 'canceled'): Promise<void>
}

export class RequestBoardError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RequestBoardError'
  }
}

const boardConfigSchema = z.object({
  url: z.url().refine((value) => value.startsWith('https://') || value.startsWith('http://localhost'), {
    message: 'the request board must be reached over https',
  }),
  token: z.string().min(16),
})

export type RequestBoardConfig = z.infer<typeof boardConfigSchema>

export function loadRequestBoardConfig(env: NodeJS.ProcessEnv = process.env): RequestBoardConfig | undefined {
  if (!env.REQUEST_BOARD_MCP_URL && !env.REQUEST_BOARD_TOKEN) return undefined
  return boardConfigSchema.parse({ url: env.REQUEST_BOARD_MCP_URL, token: env.REQUEST_BOARD_TOKEN })
}

const toolAnswerSchema = z.object({
  result: z
    .object({
      content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
      isError: z.boolean().optional(),
    })
    .optional(),
  error: z.object({ message: z.string() }).optional(),
})

export function createMcpRequestBoard(
  config: RequestBoardConfig,
  options: { fetch?: typeof fetch } = {},
): RequestBoard {
  const doFetch = options.fetch ?? fetch
  let sequence = 0
  const call = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    sequence += 1
    const response = await doFetch(config.url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.token}`,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: sequence,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })
    if (!response.ok) throw new RequestBoardError(`${name} answered ${response.status}`)
    const answer = toolAnswerSchema.parse(await response.json())
    const text = answer.result?.content.find((block) => block.type === 'text')?.text ?? ''
    if (answer.error) throw new RequestBoardError(`${name} failed: ${answer.error.message}`)
    if (answer.result?.isError) throw new RequestBoardError(`${name} failed: ${text.slice(0, 200)}`)
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }
  return {
    async open(card) {
      const created = z.object({ id: z.string().min(1) }).parse(
        await call('create_request', {
          board: card.board,
          title: card.title,
          description: card.description,
        }),
      )
      return { id: created.id }
    },
    async note(cardId, text) {
      await call('comment_request', { id: cardId, text, internal: true })
    },
    async close(cardId, resolution) {
      await call('update_request_status', { id: cardId, stage: 'done', resolution })
    },
  }
}

export function createFakeRequestBoard(): RequestBoard & {
  cards: (BoardCard & { id: string; notes: string[]; closed: string | null })[]
} {
  const cards: (BoardCard & { id: string; notes: string[]; closed: string | null })[] = []
  const find = (id: string) => {
    const card = cards.find((candidate) => candidate.id === id)
    if (!card) throw new RequestBoardError(`unknown card ${id}`)
    return card
  }
  return {
    cards,
    async open(card) {
      const id = `CARD-${cards.length + 1}`
      cards.push({ ...card, id, notes: [], closed: null })
      return { id }
    },
    async note(cardId, text) {
      find(cardId).notes.push(text)
    },
    async close(cardId, resolution) {
      find(cardId).closed = resolution
    },
  }
}
