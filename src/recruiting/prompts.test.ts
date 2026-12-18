import { describe, expect, it } from 'vitest'
import { recruitingTemplate } from '../flows/recruiting.js'
import { exampleDraft } from './fixtures.js'
import { intakeSystem, messagePrompt, messageSystem, portugueseOutput } from './prompts.js'

describe('conversation agent instructions', () => {
  it('takes a short "topo" after the pay and schedule question as a yes to both', () => {
    const system = messageSystem()
    expect(system).toContain('"topo"')
    expect(system).toContain(
      'is a clear yes to both: decide advance and do not ask for the same confirmation again',
    )
    expect(system).toContain('Ask again only when the reply is ambiguous or answers just one of the points')
    const stage = recruitingTemplate.stages.find((s) => s.key === 'conversation')
    if (!stage) throw new Error('conversation stage missing')
    const prompt = messagePrompt({
      draft: exampleDraft,
      stage,
      firstName: 'Camila',
      channel: 'whatsapp',
      conversation: [
        {
          direction: 'outbound',
          body: 'A faixa é de R$ 2.200 a R$ 3.000 mais comissão, em horário comercial. Funciona para você?',
        },
        { direction: 'inbound', body: 'topo' },
      ],
      purpose: 'Answer the last message of the candidate.',
    })
    expect(prompt).toContain('candidate: topo')
  })
})

describe('language of what people read', () => {
  it('keeps neutral wording inside standard Portuguese, never with invented endings', () => {
    expect(portugueseOutput).toContain('standard Brazilian Portuguese')
    expect(portugueseOutput).toContain('never use invented endings such as -e, -x or @')
    expect(portugueseOutput).toContain('never with "Obrigado" or "Obrigada"')
    expect(portugueseOutput).toContain('Never use emojis.')
    expect(messageSystem()).toContain(portugueseOutput)
  })
})

describe('opening intake instructions', () => {
  it('leaves the leader empty when the name could be more than one leader', () => {
    expect(intakeSystem()).toContain(
      'When the name in the request could be more than one listed leader, set hiringManagerId to null.',
    )
  })
})
