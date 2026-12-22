import { z } from 'zod'
import { flowDefinitionSchema, flowKinds } from '../../../../src/flows/model.js'
import {
  type ScriptExample,
  type ScriptExampleInput,
  scriptExampleSchema,
} from '../../../../src/offboarding/script-guide.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const templatesApi = '/api/flows/templates'

export const flowKindSchema = z.enum(flowKinds)
export type FlowKind = z.infer<typeof flowKindSchema>
export type FlowDefinition = z.infer<typeof flowDefinitionSchema>
export type FlowStep = FlowDefinition['steps'][number]

export const templateSummarySchema = z.object({
  id: z.string(),
  kind: flowKindSchema,
  name: z.string(),
  publishedVersion: z.number().nullable(),
  draftVersion: z.number().nullable(),
  activeRequests: z.number(),
})
export type TemplateSummary = z.infer<typeof templateSummarySchema>

export const templateListSchema = z.object({
  kinds: z.array(
    z.object({
      kind: flowKindSchema,
      templates: z.array(templateSummarySchema),
      actions: z.array(z.object({ key: z.string(), name: z.string() })),
    }),
  ),
})
export type TemplateList = z.infer<typeof templateListSchema>

export const versionSchema = z.object({
  version: z.number(),
  definition: flowDefinitionSchema,
  savedAt: z.string(),
  publishedAt: z.string().nullable(),
})
export type TemplateVersion = z.infer<typeof versionSchema>

export const templateSchema = z.object({
  id: z.string(),
  kind: flowKindSchema,
  name: z.string(),
  versions: z.array(versionSchema),
  editors: z.record(z.string(), z.string()).default({}),
})
export type Template = z.infer<typeof templateSchema>

export const draftTestSchema = z.object({
  requestId: z.string(),
  title: z.string(),
  plan: z.object({
    summary: z.string(),
    missing: z.array(z.string()),
    skipped: z.array(z.object({ key: z.string(), reason: z.string() })),
  }),
  steps: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      dueDate: z.string().nullable(),
      skipped: z.boolean(),
    }),
  ),
})
export type DraftTest = z.infer<typeof draftTestSchema>

export async function loadScriptExample(
  input: ScriptExampleInput,
  fetcher: typeof fetch = fetch,
): Promise<ScriptExample> {
  return send('POST', '/api/offboarding/script/example', scriptExampleSchema, input, fetcher)
}

export const suggestionSchema = z.object({ text: z.string(), definition: flowDefinitionSchema })
export type Suggestion = z.infer<typeof suggestionSchema>

export const publishedOf = (template: Template) => template.versions.find((version) => version.publishedAt)

export const draftOf = (template: Template) => {
  const latest = template.versions[0]
  return latest && latest.publishedAt === null ? latest : undefined
}

export const currentOf = (template: Template) => draftOf(template) ?? publishedOf(template)

const dev = import.meta.env.DEV
const examples = () => import('./example-data.js')
const templatePath = (id: string) => `${templatesApi}/${encodeURIComponent(id)}`

export const loadTemplates = (signal: AbortSignal) =>
  fetchJsonOr(templatesApi, templateListSchema, {
    signal,
    fallback: dev ? async () => (await examples()).templateListExample() : undefined,
  })

export const loadTemplate = (id: string, signal: AbortSignal) =>
  fetchJsonOr(templatePath(id), templateSchema, {
    signal,
    fallback: dev ? async () => (await examples()).templateExample(id) : undefined,
  })

export class SendError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`template request failed with ${status}`)
  }
}

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT',
  path: string,
  schema: Schema,
  payload: unknown,
  fetcher: typeof fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new SendError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  if (response.status === 204) return undefined as z.infer<Schema>
  return schema.parse(await response.json())
}

const anything = z.unknown()

export const createTemplate = (
  input: { kind: FlowKind; name: string; from: string | null },
  fetcher: typeof fetch = fetch,
) => send('POST', templatesApi, templateSchema, input, fetcher)

export const saveDraft = (id: string, definition: FlowDefinition, fetcher: typeof fetch = fetch) =>
  send('PUT', `${templatePath(id)}/draft`, anything, { definition }, fetcher)

export const publishTemplate = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${templatePath(id)}/publish`, anything, {}, fetcher)

export async function testTemplate(id: string, limit: number, fetcher: typeof fetch = fetch) {
  try {
    return await send(
      'POST',
      `${templatePath(id)}/test`,
      z.object({ tests: z.array(draftTestSchema) }),
      { limit },
      fetcher,
    )
  } catch (error) {
    if (dev && !(error instanceof SendError && error.status < 500)) {
      return { tests: (await examples()).testExample() }
    }
    throw error
  }
}

export async function loadSuggestions(id: string, fetcher: typeof fetch = fetch): Promise<Suggestion[]> {
  try {
    const { suggestions } = await send(
      'POST',
      `${templatePath(id)}/suggestions`,
      z.object({ suggestions: z.array(suggestionSchema) }),
      {},
      fetcher,
    )
    return suggestions
  } catch (error) {
    if (dev && !(error instanceof SendError && error.status < 500))
      return (await examples()).suggestionsExample(id)
    return []
  }
}

export const dismissSuggestion = (id: string, text: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${templatePath(id)}/suggestions/dismiss`, anything, { text }, fetcher)
