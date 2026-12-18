import { describe, expect, it } from 'vitest'
import { withoutEmoji } from './emoji.js'

describe('withoutEmoji', () => {
  it('drops emojis and the spaces they leave behind', () => {
    expect(withoutEmoji('Oi, Marina! 😊 Agradecemos o interesse 🙌🏽.')).toBe(
      'Oi, Marina! Agradecemos o interesse.',
    )
    expect(withoutEmoji('Até amanhã 👋\nQualquer dúvida, é só chamar ✨')).toBe(
      'Até amanhã\nQualquer dúvida, é só chamar',
    )
    expect(withoutEmoji('Família 👨‍👩‍👧 e ❤️ aqui')).toBe('Família e aqui')
  })

  it('keeps plain text, numbers and punctuation as they are', () => {
    const text = 'A entrevista é dia 4/1, às 10h. Salário: R$ 5.000 (CLT) #1 & 100%.'
    expect(withoutEmoji(text)).toBe(text)
  })
})
