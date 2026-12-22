import type { FlowDefinition, FlowDocument } from './model.js'

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export function stepDocument(
  definition: Pick<FlowDefinition, 'documents'>,
  stepName: string,
  variant?: string,
): FlowDocument | undefined {
  const titled = (title: string) =>
    definition.documents.find((document) => normalize(document.title) === normalize(title))
  return (variant ? titled(`${stepName} (${variant})`) : undefined) ?? titled(stepName)
}

export function documentsOutsideEmails(
  definition: Pick<FlowDefinition, 'documents' | 'steps'>,
): FlowDocument[] {
  const emails = definition.steps
    .filter((step) => step.action === 'draft_email')
    .map((step) => normalize(step.name))
  return definition.documents.filter((document) => {
    const title = normalize(document.title)
    return !emails.some((name) => title === name || title.startsWith(`${name} (`))
  })
}

export const signDocuments = (
  before: readonly FlowDocument[],
  after: readonly FlowDocument[],
  change: NonNullable<FlowDocument['changed']>,
): FlowDocument[] =>
  after.map(({ title, body }) => {
    const same = before.find((document) => document.title === title && document.body === body)
    if (!same) return { title, body, changed: change }
    return same.changed ? { title, body, changed: same.changed } : { title, body }
  })
