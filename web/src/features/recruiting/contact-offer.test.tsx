import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ContactOfferNotice } from './contact-offer.js'
import { messages } from './messages.js'

const text = messages.contactOffer
const at = '2026-12-22T12:00:00.000Z'
const phone = { current: '+55 21 98888-1111', offered: '+55 11 97777-2222' }

const html = (offer: Parameters<typeof ContactOfferNotice>[0]['offer']) =>
  renderToStaticMarkup(<ContactOfferNotice offer={offer} name="Lia" onSettle={async () => {}} />)

describe('the notice of a new contact', () => {
  it('shows both phones and asks to confirm through the old one', () => {
    const page = html({ at, name: null, phone })
    expect(page).toContain(phone.current)
    expect(page).toContain(phone.offered)
    expect(page).toContain('Ligue para Lia no telefone atual')
    expect(page).toContain(text.accept)
    expect(page).toContain(text.refuse)
  })

  it('asks for the e-mail when there was no phone before', () => {
    const page = html({ at, name: null, phone: { ...phone, current: null } })
    expect(page).toContain(text.noPhone)
    expect(page).toContain('pelo e-mail da inscrição')
  })

  it('shows both names when only the name changed', () => {
    const page = html({ at, name: { current: 'Lia Prado', offered: 'Lia Melo' }, phone: null })
    expect(page).toContain(text.nameTitle)
    expect(page).toContain('Lia Prado')
    expect(page).toContain('Lia Melo')
  })
})
