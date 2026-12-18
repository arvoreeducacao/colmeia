import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { FileMediaType } from '../agents/gateway.js'
import type { CollectedDocument } from '../flows/model.js'

export const MAX_FILE_BYTES = 10 * 1024 * 1024

export function linkToken(secret: string, requestId: string, version: number): string {
  return createHmac('sha256', secret)
    .update(`admission-link:${requestId}:${version}`)
    .digest('base64url')
    .slice(0, 32)
}

export function linkPath(secret: string, requestId: string, version: number): string {
  return `${requestId}.${linkToken(secret, requestId, version)}`
}

export const LINK_IDLE_DAYS = 14

export function linkExpired(
  output: { linkIssuedAt?: string | null; sentAt: string | null; remindedAt: string | null },
  now: Date,
): boolean {
  const times = [output.linkIssuedAt, output.sentAt, output.remindedAt]
    .filter((value): value is string => typeof value === 'string')
    .map((value) => Date.parse(value))
    .filter((value) => !Number.isNaN(value))
  if (times.length === 0) return false
  return now.getTime() - Math.max(...times) > LINK_IDLE_DAYS * 24 * 60 * 60 * 1000
}

export function readLink(link: string): { requestId: string; token: string } | null {
  const match = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{32})$/.exec(link)
  return match ? { requestId: match[1] as string, token: match[2] as string } : null
}

export function linkMatches(secret: string, requestId: string, version: number, token: string): boolean {
  const expected = Buffer.from(linkToken(secret, requestId, version))
  const given = Buffer.from(token)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

export function sniffMediaType(bytes: Uint8Array): FileMediaType | null {
  const starts = (...values: number[]) => values.every((value, index) => bytes[index] === value)
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'application/pdf'
  if (starts(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png'
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42) {
    return 'image/webp'
  }
  return null
}

export const documentIssues = ['unreadable', 'wrong_document', 'name_mismatch', 'expired'] as const
export type DocumentIssue = (typeof documentIssues)[number]

export const documentCheckSchema = z.object({
  readable: z.boolean(),
  isRequestedDocument: z.boolean(),
  nameOnDocument: z.enum(['matches', 'differs', 'absent']),
  expired: z.boolean(),
  numbers: z.object({
    cpf: z.string().max(20).nullable(),
    nationalId: z.string().max(20).nullable(),
    pis: z.string().max(20).nullable(),
  }),
  address: z
    .object({
      street: z.string().max(200),
      zipCode: z.string().max(12).nullable(),
      city: z.string().max(80).nullable(),
      state: z.string().max(2).nullable(),
    })
    .nullable()
    .optional(),
  company: z
    .object({
      legalName: z.string().max(200),
      cnpj: z.string().max(20),
      street: z.string().max(200),
      zipCode: z.string().max(12),
      city: z.string().max(80),
      state: z.string().max(2),
    })
    .nullable()
    .optional(),
})
export type DocumentCheck = z.infer<typeof documentCheckSchema>

export const documentCheckSystem = `You check one file that a newly hired person sent to the people team.
Say whether the file is readable, whether it is the document that was asked for, whether the name on it matches the person (absent when the document shows no name), and whether it is expired (false when it has no expiry).
Copy the CPF, the RG number and the PIS number only when this file shows them, exactly as printed; otherwise null.
When the file is a proof of address, copy the address as printed: street, number, complement and neighbourhood in street, then the CEP, the city and the state in two letters; otherwise address is null.
When the file is a CNPJ card (Comprovante de Inscrição e de Situação Cadastral), copy the company legal name, the CNPJ, the street address with number, complement and neighbourhood, the CEP, the city and the state in two letters; otherwise company is null.
Do not describe anything else in the file.`

export function documentCheckPrompt(document: CollectedDocument, personName: string): string {
  return `The person is ${personName}. The people team asked for: "${document.name}". Check the attached file.`
}

export function issueOf(check: DocumentCheck): DocumentIssue | null {
  if (!check.readable) return 'unreadable'
  if (!check.isRequestedDocument) return 'wrong_document'
  if (check.nameOnDocument === 'differs') return 'name_mismatch'
  if (check.expired) return 'expired'
  return null
}

export const issueText: Record<DocumentIssue, string> = {
  unreadable: 'Não deu para ler o arquivo. Mande uma foto nítida, com o documento inteiro, ou o PDF.',
  wrong_document: 'Este arquivo não parece ser o documento pedido. Confira e mande de novo.',
  name_mismatch: 'O nome no documento não é o seu. Confira e mande de novo.',
  expired: 'O documento está vencido. Mande um que esteja dentro da validade.',
}

const digits = (value: string) => value.replace(/\D/g, '')

export function validCpf(value: string): string | null {
  const cpf = digits(value)
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return null
  const check = (length: number) => {
    let sum = 0
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (length + 1 - i)
    const rest = (sum * 10) % 11
    return rest === 10 ? 0 : rest
  }
  return check(9) === Number(cpf[9]) && check(10) === Number(cpf[10]) ? cpf : null
}

export function validPis(value: string): string | null {
  const pis = digits(value)
  if (pis.length !== 11 || /^(\d)\1{10}$/.test(pis)) return null
  const weights = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
  const sum = weights.reduce((total, weight, index) => total + weight * Number(pis[index]), 0)
  const rest = 11 - (sum % 11)
  return (rest >= 10 ? 0 : rest) === Number(pis[10]) ? pis : null
}

export function validNationalId(value: string): string | null {
  const id = value.replace(/[^0-9A-Za-z]/g, '').toUpperCase()
  return id.length >= 5 && id.length <= 14 ? id : null
}

export const encodeFile = (mediaType: FileMediaType, data: Buffer) =>
  `${mediaType};base64,${data.toString('base64')}`

export function decodeFile(value: string): { mediaType: string; data: Buffer } | null {
  const separator = value.indexOf(';base64,')
  if (separator < 0) return null
  return { mediaType: value.slice(0, separator), data: Buffer.from(value.slice(separator + 8), 'base64') }
}
