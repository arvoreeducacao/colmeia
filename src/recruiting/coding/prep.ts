import { z } from 'zod'
import { bringSchema } from './setup.js'

const httpUrl = z
  .string()
  .trim()
  .max(2_000)
  .refine((value) => /^https?:\/\//i.test(value), { message: 'use an http or https address' })

export const prepKitSchema = z.object({
  howWeWork: z.string().trim().max(20_000).default(''),
  sections: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        body: z.string().trim().max(20_000).default(''),
        links: z
          .array(
            z.object({
              title: z.string().trim().min(1).max(200),
              url: httpUrl,
              why: z.string().trim().max(400).default(''),
            }),
          )
          .max(30)
          .default([]),
      }),
    )
    .max(20)
    .default([]),
  practice: z
    .object({
      enabled: z.boolean().default(false),
      mode: z.enum(['free', 'challenge']).default('challenge'),
      challengeId: z.uuid().nullable().default(null),
      minutes: z.number().int().min(5).max(120).default(20),
      budgetUsd: z.number().min(0.1).max(20).default(1),
    })
    .default({ enabled: false, mode: 'free', challengeId: null, minutes: 20, budgetUsd: 1 }),
  bring: bringSchema.default({ skills: true, claudeMd: true }),
  monthlyAiUsd: z.number().min(10).max(5_000).default(200),
})

export type PrepKit = z.infer<typeof prepKitSchema>

export const DEFAULT_PREP_KIT: PrepKit = {
  howWeWork:
    'Na entrevista de código você resolve um problema real num ambiente só seu, com terminal, editor e o Claude Code. Usar a IA é esperado: queremos ver como você pensa, conduz o agente e confere o que ele faz.\n\nNão há pegadinha de memória. Leia o enunciado até o fim, rode os testes e entregue uma mudança pequena e clara.',
  sections: [
    {
      title: 'Antes do dia',
      body: 'Use um computador com navegador atualizado e reserve o tempo inteiro sem interrupção. Não precisa instalar nada.',
      links: [],
    },
    {
      title: 'Claude Code em cinco minutos',
      body: 'O Claude Code já abre pronto para conversar. Peça uma coisa de cada vez, leia o que ele propõe e rode os testes antes de aceitar.',
      links: [
        {
          title: 'Guia rápido do Claude Code',
          url: 'https://docs.anthropic.com/en/docs/claude-code/quickstart',
          why: 'Mostra os comandos básicos em poucos minutos.',
        },
      ],
    },
  ],
  practice: { enabled: false, mode: 'free', challengeId: null, minutes: 20, budgetUsd: 1 },
  bring: { skills: true, claudeMd: true },
  monthlyAiUsd: 200,
}
