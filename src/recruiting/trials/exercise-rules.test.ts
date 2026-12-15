import { describe, expect, it } from 'vitest'
import {
  caseOutcome,
  editableOf,
  lineChange,
  scoreOutcomes,
  scriptWith,
  sectionOf,
} from './exercise-rules.js'

const script =
  '# Roteiro\n\n## Abertura\nApresente.\n\n## Contatos\nSiga com quem respondeu.\n### Detalhe\nSem pressa.\n\n## Fechamento\nMarque.'

describe('correct-the-AI exercise rules', () => {
  it('cuts the editable section by its heading and puts the edit back in place', () => {
    expect(sectionOf(script, 'Contatos')?.content).toBe('Siga com quem respondeu.\n### Detalhe\nSem pressa.')
    expect(sectionOf(script, 'Nada')).toBeNull()
    expect(editableOf({ baseContent: script, sectionTitle: null })).toBe(script)
    const edited = scriptWith({ baseContent: script, sectionTitle: 'Contatos' }, 'Peça quem decide.')
    expect(edited).toContain('## Contatos\nPeça quem decide.\n\n## Fechamento')
    expect(edited).toContain('## Abertura\nApresente.')
  })

  it('counts changed lines ignoring spacing', () => {
    expect(lineChange('a\nb\nc', 'a\n  b \nd\ne')).toEqual({ added: 2, removed: 1 })
    expect(lineChange('a\nb', 'a\n\nb')).toEqual({ added: 0, removed: 0 })
  })

  it('scores goals, kept controls and a short change like the CRM exercise', () => {
    expect(caseOutcome('target', [true, true])).toBe('done')
    expect(caseOutcome('target', [true, false])).toBe('varied')
    expect(caseOutcome('control', [false, false])).toBe('broken')
    expect(caseOutcome('control', [true, null])).toBe('failed')
    const scored = scoreOutcomes(
      [
        { kind: 'target', outcome: 'done' },
        { kind: 'target', outcome: 'varied' },
        { kind: 'control', outcome: 'kept' },
      ],
      8,
    )
    expect(scored).toEqual({
      score: 6,
      parts: { goal: 3.5, controls: 2, size: 0.5 },
      targetsDone: 1,
      controlsKept: 1,
    })
  })
})
