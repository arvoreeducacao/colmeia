import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Role } from '../../../../src/core/types.js'
import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { exampleProfileData } from '../../../../src/profile/fixtures.js'
import type { Session } from '../../session/session.js'
import { ContactForm, contactDraft, readContact } from './contact-form.js'
import { DeclarationForm } from './declaration-section.js'
import {
  EducationSection,
  educationTitle,
  educationWhen,
  emptyDraft,
  readDraft,
} from './education-section.js'
import { formatMoney, formatPercent, parseMoney } from './format.js'
import { amountHint, CurrentPay, PayHistory, readSalaryDraft } from './pay-tab.js'
import { ContactFacts } from './personal-tab.js'
import { codeOf, loadDeclaration, loadPay, loadPersonal, saveSalary } from './records-api.js'

const id = (key: string) => examplePeopleIds[key] as string
const signal = new AbortController().signal

const sessionOf = (key: string, roles: Role[] = ['employee']): Session => {
  const person = exampleProfileData.people.find((candidate) => candidate.id === id(key))
  if (!person) throw new Error('missing example person')
  return { person, roles }
}

const render = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)
const nothing = async () => {}

const answerWith = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  )

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('money', () => {
  it('reads values as people write them in Brazil and refuses what is not clear', () => {
    expect(['7.500,00', '7500', 'R$ 7.500', '7500,5', '11.500,00'].map(parseMoney)).toEqual([
      '7500.00',
      '7500.00',
      '7500.00',
      '7500.50',
      '11500.00',
    ])
    expect(['', '7500.50', '7.50', 'sete mil', '50', '99.999.999', '1.2345'].map(parseMoney)).toEqual(
      Array(7).fill(null),
    )
    expect(formatMoney('11500.00')).toBe('R$ 11.500,00')
    expect([21.1, -3, 0].map(formatPercent)).toEqual(['+21,1%', '-3%', '0%'])
  })
})

describe('contact', () => {
  const fields = [
    { field: 'phone' as const, value: '11900000201', changedAt: null },
    { field: 'birth_date' as const, value: null, changedAt: null },
    { field: 'address' as const, value: 'Rua do Favo, 25, Campinas', changedAt: '2026-12-22T15:00:00.000Z' },
    { field: 'emergency_contact' as const, value: 'Nina, irmã, (11) 90000-0209', changedAt: null },
  ]
  const before = contactDraft(fields)
  const read = (patch: Partial<typeof before>) => readContact(before, { ...before, ...patch }, '2026-12-22')

  it('sends only what changed', () => {
    expect(read({})).toEqual({ input: {}, problems: {} })
    expect(read({ address: 'Rua Nova, 10, Campinas ' }).input).toEqual({ address: 'Rua Nova, 10, Campinas' })
    expect(read({ emergency_contact: '' }).input).toEqual({ emergency_contact: null })
  })

  it('says what is wrong in each field', () => {
    expect(read({ phone: '123', address: '', birth_date: '2030-01-01' }).problems).toEqual({
      phone: 'Escreva o telefone com o DDD.',
      address: 'Escreva o endereço completo.',
      birth_date: 'Escreva uma data de nascimento válida.',
    })
  })

  it('shows the form filled in and the day a value changed', () => {
    const form = render(<ContactForm fields={fields} save={nothing} onClose={() => {}} />)
    expect(form).toContain('+55 (11) 90000-0201')
    expect(form).toContain('Rua do Favo, 25, Campinas</textarea>')
    const facts = render(<ContactFacts fields={fields} />)
    expect(facts.match(/Mudou em 22 de dezembro de 2026/g)).toHaveLength(1)
  })
})

describe('pay', () => {
  it('shows the person the current salary and each raise, with nothing to edit', async () => {
    answerWith(502, null)
    const pay = await loadPay(id('lara'), sessionOf('lara'))(signal)
    expect(render(<CurrentPay pay={pay} />)).toContain(
      'R$ 11.500,00</b><span class="pp-note">desde 1 de agosto',
    )
    const html = render(<PayHistory pay={pay} onRecord={() => {}} onRemove={nothing} />)
    expect(html).toContain('+21,1%')
    expect(html).toContain('Promoção')
    expect(html).toContain('Primeiro registro')
    expect(html).not.toContain('<button')
  })

  it('gives payroll the way to record and to fix an entry', async () => {
    answerWith(502, null)
    const pay = await loadPay(id('lara'), sessionOf('joana', ['employee', 'payroll']))(signal)
    const html = render(<PayHistory pay={pay} onRecord={() => {}} onRemove={nothing} />)
    expect(html).toContain('Registrar salário')
    expect(html).toContain('aria-label="Remover o salário de R$ 9.500,00"')
  })

  it('refuses the leader and the people team', async () => {
    answerWith(502, null)
    for (const session of [sessionOf('igor'), sessionOf('marta', ['employee', 'people_team'])]) {
      await expect(loadPay(id('lara'), session)(signal)).rejects.toMatchObject({ status: 403 })
    }
  })

  it('says what the typed value means before it is saved', () => {
    expect(amountHint('', '11500.00')).toBe('Ex.: 7.500,00')
    expect(amountHint('12.500', '11500.00')).toBe('R$ 12.500,00, +8,7% sobre o salário atual')
    expect(amountHint('11.500', '11500.00')).toBe('R$ 11.500,00, igual ao salário atual')
    expect(amountHint('7.500', undefined)).toBe('R$ 7.500,00')
  })

  it('asks for the date, the value and the reason', () => {
    expect(readSalaryDraft({ effectiveDate: null, amount: 'x', reason: null })).toEqual({
      problems: {
        effectiveDate: 'Escolha a data.',
        amount: 'Escreva o valor em reais, como 7.500,00.',
        reason: 'Escolha o motivo.',
      },
    })
    expect(readSalaryDraft({ effectiveDate: '2026-06-01', amount: '7.500', reason: 'merit' })).toEqual({
      input: { effectiveDate: '2026-06-01', amount: '7500.00', reason: 'merit' },
    })
  })

  it('keeps the reason of a refusal for the screen', async () => {
    answerWith(409, { error: 'same_date' })
    const input = { effectiveDate: '2026-06-01', amount: '7500.00', reason: 'merit' } as const
    const error = await saveSalary(id('lara'), sessionOf('joana'), input).catch((cause: unknown) => cause)
    expect(codeOf(error)).toBe('same_date')
    expect(codeOf(new Error('offline'))).toBe('failed')
  })
})

describe('personal data', () => {
  it('lists the contact fields and marks what is missing', async () => {
    answerWith(502, null)
    const personal = await loadPersonal(id('hugo'), sessionOf('marta', ['employee', 'people_team']))(signal)
    const html = render(<ContactFacts fields={personal.fields} />)
    expect(html).toContain('<dt>Nascimento</dt><dd>27 de janeiro de 1991</dd>')
    expect(html).toContain('<dt>Endereço</dt><dd><span class="e-muted">Não informado</span></dd>')
  })

  it('names each course and when it ended', () => {
    expect(educationTitle({ level: 'undergraduate', course: 'Letras' })).toBe('Graduação em Letras')
    expect(educationTitle({ level: 'high_school', course: null })).toBe('Ensino médio')
    expect(educationTitle({ level: 'course', course: 'Libras' })).toBe('Libras')
    expect(educationWhen({ status: 'completed', endYear: 2019 })).toBe('Concluída em 2019')
    expect(educationWhen({ status: 'in_progress', endYear: null })).toBe('Em andamento')
  })

  it('offers to edit only to who can', () => {
    const section = (canEdit: boolean) =>
      render(<EducationSection personId="x" session={sessionOf('marta')} entries={[]} canEdit={canEdit} />)
    expect(section(true)).toContain('Adicionar')
    expect(section(false)).not.toContain('Adicionar')
    expect(section(false)).toContain('Nenhuma formação registrada.')
  })

  it('checks the draft before it is sent', () => {
    expect(readDraft(emptyDraft)).toEqual({ problems: { level: 'Escolha o nível.' } })
    expect(readDraft({ ...emptyDraft, level: 'masters', endYear: '19' })).toEqual({
      problems: {
        course: 'Escreva o nome do curso.',
        endYear: 'Use um ano com quatro números, entre 1940 e 2100.',
      },
    })
    expect(readDraft({ ...emptyDraft, level: 'high_school', course: 'ignored' })).toEqual({
      input: { level: 'high_school', course: null, institution: null, status: 'completed', endYear: null },
    })
  })
})

describe('self declaration', () => {
  it('opens only for the person, with the promise of who reads it', async () => {
    answerWith(502, null)
    const answers = await loadDeclaration(id('marta'), sessionOf('marta'))(signal)
    const html = render(<DeclarationForm answers={answers} save={nothing} />)
    expect(html).toContain('É opcional, e só você vê as respostas.')
    expect(html).toContain('Parda')
    expect(html).toContain('Sem resposta')
    expect(html).toContain('Apagar tudo')
    await expect(
      loadDeclaration(id('marta'), sessionOf('joana', ['employee', 'payroll']))(signal),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('has nothing to erase before the first answer', () => {
    const empty = { raceColor: null, genderIdentity: null, disability: null }
    expect(render(<DeclarationForm answers={empty} save={nothing} />)).not.toContain('Apagar tudo')
  })
})
