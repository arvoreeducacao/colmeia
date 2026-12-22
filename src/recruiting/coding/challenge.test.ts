import { describe, expect, it } from 'vitest'
import { candidateFiles } from './challenge.js'

const code = { path: 'src/stock.js', content: 'export const a = 1\n' }

describe('the files the candidate opens', () => {
  it('carry the brief, so the agent can read it', () => {
    expect(candidateFiles({ brief: ' Corrija o saldo. ', starterFiles: [code] })).toEqual([
      code,
      { path: 'CHALLENGE.md', content: 'Corrija o saldo.\n' },
    ])
  })

  it('stay as they are when the brief is already there', () => {
    const readme = { path: 'README.md', content: 'Corrija o saldo.\n' }
    const own = { path: 'challenge.md', content: 'Outra versão' }
    for (const file of [readme, own])
      expect(candidateFiles({ brief: 'Corrija o saldo.', starterFiles: [code, file] })).toEqual([code, file])
  })
})
