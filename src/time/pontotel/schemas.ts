import { z } from 'zod'

const externalId = z.union([z.string().min(1), z.number()]).transform(String)
const reference = z.object({ id: externalId })
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}/)
  .transform((value) => value.slice(0, 10))

export const loginResponseSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive().optional(),
})

export const pageSchema = <T extends z.ZodType>(item: T) =>
  z.object({
    itens: z.array(item),
    total: z.number().int().nonnegative(),
    pagina: z.number().int().nonnegative(),
    por_pagina: z.number().int().positive(),
  })

export const employeeSchema = z.object({
  id: externalId,
  nome: z.string().min(1),
  email: z.string().nullish(),
  deletado: z.boolean().optional().default(false),
})
export type ProviderEmployee = z.infer<typeof employeeSchema>

export const punchSchema = z.object({
  id: externalId,
  empregado: reference,
  dataHora: z.iso.datetime({ offset: true }),
  deletado: z.boolean().optional().default(false),
  ultimaModificacaoEm: z.iso.datetime({ offset: true }).optional(),
})
export type ProviderPunch = z.infer<typeof punchSchema>

export const leaveSchema = z.object({
  id: externalId,
  empregado: reference,
  inicio: calendarDate,
  fim: calendarDate.nullish(),
  motivo: z.string().nullish(),
  deletado: z.boolean().optional().default(false),
})
export type ProviderLeave = z.infer<typeof leaveSchema>
