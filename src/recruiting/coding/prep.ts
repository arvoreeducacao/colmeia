import { isDeepStrictEqual } from 'node:util'
import { z } from 'zod'
import type { CodingLocale } from './locale.js'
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
  bring: bringSchema.default({ skills: true, claudeMd: true, mcpServers: true }),
  monthlyAiUsd: z.number().min(10).max(5_000).default(200),
  personAiUsd: z.number().min(0.5).max(100).default(50),
  opensDaysBefore: z.number().int().min(1).max(60).nullable().default(null),
})

export const prepMarks = ['welcome', 'setup', 'setup_skipped', 'practice', 'practice_skipped'] as const
export type PrepMark = (typeof prepMarks)[number]

const opposites: Partial<Record<PrepMark, PrepMark>> = {
  setup: 'setup_skipped',
  setup_skipped: 'setup',
  practice: 'practice_skipped',
  practice_skipped: 'practice',
}

export const oppositeMark = (mark: PrepMark): PrepMark | null => opposites[mark] ?? null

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
  bring: { skills: true, claudeMd: true, mcpServers: true },
  monthlyAiUsd: 200,
  personAiUsd: 50,
  opensDaysBefore: null,
}

export function prepOpensAt(
  kit: Pick<PrepKit, 'opensDaysBefore'>,
  scheduledAt: string | null | undefined,
  now: Date,
): string | null {
  if (!scheduledAt || kit.opensDaysBefore === null) return null
  const at = Date.parse(scheduledAt) - kit.opensDaysBefore * 86_400_000
  return at > now.getTime() ? new Date(at).toISOString() : null
}

const DEFAULT_PREP_TEXT_EN: Pick<PrepKit, 'howWeWork' | 'sections'> = {
  howWeWork:
    'In the coding interview you solve a real problem in an environment of your own, with a terminal, an editor and Claude Code. Using AI is expected: we want to see how you think, how you steer the agent and how you check its work.\n\nThere are no trick questions about things to memorize. Read the brief to the end, run the tests and submit a small, clear change.',
  sections: [
    {
      title: 'Before the day',
      body: 'Use a computer with an up-to-date browser and set the whole time aside. You do not need to install anything.',
      links: [],
    },
    {
      title: 'Claude Code in five minutes',
      body: 'Claude Code is already open and ready to talk. Ask for one thing at a time, read what it suggests and run the tests before you accept it.',
      links: [
        {
          title: 'Claude Code quickstart',
          url: 'https://docs.anthropic.com/en/docs/claude-code/quickstart',
          why: 'Shows the basic commands in a few minutes.',
        },
      ],
    },
  ],
}

export function localizedKit(kit: PrepKit, locale: CodingLocale): PrepKit {
  if (locale === 'pt') return kit
  return {
    ...kit,
    howWeWork: kit.howWeWork === DEFAULT_PREP_KIT.howWeWork ? DEFAULT_PREP_TEXT_EN.howWeWork : kit.howWeWork,
    sections: kit.sections.map((section) => {
      const at = DEFAULT_PREP_KIT.sections.findIndex((known) => isDeepStrictEqual(known, section))
      return DEFAULT_PREP_TEXT_EN.sections[at] ?? section
    }),
  }
}
