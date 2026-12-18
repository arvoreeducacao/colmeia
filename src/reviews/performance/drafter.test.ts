import { describe, expect, it } from 'vitest'
import { withoutEnglishLevels } from './drafter.js'

describe('withoutEnglishLevels', () => {
  it('writes the level names in Portuguese, without the quotes around them', () => {
    expect(withoutEnglishLevels("Por falta de base, o nível fica em 'meets' até haver registros.")).toBe(
      'Por falta de base, o nível fica em atende até haver registros.',
    )
    expect(withoutEnglishLevels('Ficou Above no resultado e below na autonomia.')).toBe(
      'Ficou supera no resultado e abaixo na autonomia.',
    )
    expect(withoutEnglishLevels('Entregou a meta do trimestre.')).toBe('Entregou a meta do trimestre.')
  })
})
