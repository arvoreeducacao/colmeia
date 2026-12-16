import { createHash, randomInt, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

export const reportStatuses = ['received', 'in_review', 'closed'] as const
export type ReportStatus = (typeof reportStatuses)[number]

export const reportChannels = ['slack', 'web'] as const
export type ReportChannel = (typeof reportChannels)[number]

export const MAX_REPORT_LENGTH = 20_000
export const MAX_MESSAGE_LENGTH = 5_000
export const INTAKE_DAYS = 7

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CHAR = '[A-HJ-NP-Z2-9]'

const randomCode = (groups: number) =>
  Array.from({ length: groups }, () =>
    Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''),
  ).join('-')

export const newProtocol = () => randomCode(2)
export const newKey = () => randomCode(4)

const keyPattern = new RegExp(`(?<![A-Z0-9-])(${CHAR}{4}-${CHAR}{4}-${CHAR}{4}-${CHAR}{4})(?![A-Z0-9-])`, 'i')
const protocolPattern = new RegExp(`(?<![A-Z0-9-])(${CHAR}{4}-${CHAR}{4})(?![A-Z0-9-])`, 'i')

export function findCodes(text: string): { protocol: string | null; key: string | null; rest: string } {
  const key = keyPattern.exec(text)?.[1] ?? null
  const withoutKey = key ? text.replace(key, ' ') : text
  const protocol = protocolPattern.exec(withoutKey)?.[1] ?? null
  const rest = (protocol ? withoutKey.replace(protocol, ' ') : withoutKey).replace(/\s+/g, ' ').trim()
  return { protocol: protocol?.toUpperCase() ?? null, key: key?.toUpperCase() ?? null, rest }
}

export const accessHash = (protocol: string, key: string) =>
  createHash('sha256').update(`${protocol.toUpperCase()}:${key.toUpperCase()}`).digest('base64url')

export function sameHash(stored: string, protocol: string, key: string): boolean {
  const given = Buffer.from(accessHash(protocol, key))
  const expected = Buffer.from(stored)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

export const reportText = z.string().trim().min(1).max(MAX_REPORT_LENGTH)
export const messageInputSchema = z.object({ text: z.string().trim().min(1).max(MAX_MESSAGE_LENGTH) })
export const statusInputSchema = z.object({ status: z.enum(['in_review', 'closed']) })

export const intakeSchema = z.object({
  text: z.string().max(MAX_REPORT_LENGTH),
  excluded: z.array(z.uuid()).default([]),
})
export type Intake = z.infer<typeof intakeSchema>

export const statusLabel: Record<ReportStatus, string> = {
  received: 'recebido',
  in_review: 'em análise',
  closed: 'encerrado',
}
