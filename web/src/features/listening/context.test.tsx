import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { generateKeyPair, sealFor, toBase64Url } from '../../../../src/e2e/index.js'
import type { ContextFinding, ContextSearch } from './api.js'
import { contextSchema, reportDetailSchema } from './api.js'
import { FindingBlock, findingState, InvolvedBox, itemsOf, openFinding, PersonContext } from './context.js'
import { exampleReport, exampleReportRows } from './example-data.js'
import { groupOpenings, ReportBody } from './report-page.js'

const rita = { id: 'p-rita', name: 'Rita Fictícia' }
const rafael = { id: 'p-rafael', name: 'Rafael Moreira' }

const finding = (over: Partial<ContextFinding> = {}): ContextFinding => ({
  id: 'f-1',
  kind: 'meeting',
  heldAt: '2026-12-10T15:00:00.000Z',
  atSecond: 369,
  link: 'https://recorder.example.com/m/1',
  sealed: {
    subject: { kind: 'case', id: 'c-1', field: 'findings' },
    ciphertext: 'e2e1.x',
    keyId: 'key-1',
    envelope: 'wrapped',
  },
  ...over,
})

const search = (findings: ContextFinding[]): ContextSearch => ({
  searchedAt: '2026-12-17T14:00:00.000Z',
  searchedBy: rita,
  days: 90,
  results: [{ person: rafael, findings }],
})

const render = (found: ContextSearch, session: Parameters<typeof PersonContext>[0]['session'] = null) =>
  renderToStaticMarkup(
    <PersonContext
      search={found}
      result={found.results[0] as ContextSearch['results'][number]}
      onAnother={() => {}}
      session={session}
    />,
  )

describe('the people a report involves', () => {
  const box = (involved: { id: string; name: string }[]) =>
    renderToStaticMarkup(<InvolvedBox reportId="r-1" initial={involved} />)

  it('offers to add a person and no search until someone is added', () => {
    const html = box([])
    expect(html).toContain('Quem está envolvido')
    expect(html).toContain('Ninguém foi adicionado ainda.')
    expect(html).toContain('Adicionar pessoa')
    expect(html).not.toContain('Buscar o contexto')
  })

  it('lists who is involved with one primary action and the line about the access history', () => {
    const html = box([rafael])
    expect(html).toContain('Rafael Moreira')
    expect(html).toContain('aria-label="Tirar Rafael Moreira do relato"')
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html).toContain('Buscar o contexto')
    expect(html).toContain('A busca fica registrada no histórico de acesso deste relato.')
    expect(html).not.toContain('sugerido pela IA')
  })

  it('sits in the side column of the report with the name of the report intact', () => {
    const report = { ...exampleReport(exampleReportRows[0]?.id as string), involved: [rafael] }
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReportBody report={report} onSaved={() => {}} />
      </MemoryRouter>,
    )
    expect(html.indexOf('Quem está envolvido')).toBeGreaterThan(html.indexOf('>Situação</h2>'))
    expect(html.indexOf('Quem está envolvido')).toBeLessThan(html.indexOf('>Detalhes</h2>'))
  })

  it('parses a report that has no involved list as an empty one', () => {
    const { involved: _drop, ...rest } = exampleReport(exampleReportRows[0]?.id as string)
    expect(reportDetailSchema.parse(rest).involved).toEqual([])
  })
})

describe('the context found for a person', () => {
  it('shows the count, the moment, the link and the footer, and keeps the reason sealed while locked', () => {
    const html = render(
      search([finding(), finding({ id: 'f-2', kind: 'direct', atSecond: null, link: null })]),
    )
    expect(html).toContain('O que a IA achou sobre Rafael Moreira')
    expect(html).toContain('2 conversas nos últimos 90 dias')
    expect(html).toContain('Reunião gravada')
    expect(html).toContain('Conversa no Slack')
    expect(html).toContain('minuto 06:09')
    expect(html).toContain('Abrir a gravação')
    expect(html).toContain('href="https://recorder.example.com/m/1"')
    expect(html).toContain('O motivo fica trancado. Destrave o cofre para ler.')
    expect(html).toContain('Busca feita por Rita Fictícia em 17 de dez, registrada no histórico de acesso.')
    expect(html).not.toContain('Nada nos últimos')
  })

  it('says one conversation in the singular', () => {
    expect(render(search([finding()]))).toContain('1 conversa nos últimos 90 dias')
  })

  it('asks to create the key when the person has none', () => {
    const html = render(search([finding({ sealed: { ...finding().sealed, keyId: null, envelope: null } })]))
    expect(html).toContain('O motivo fica trancado. Crie a sua chave para ler.')
    expect(html).not.toContain('Destrave o cofre')
  })

  it('says plainly there is nothing, without saying the person did nothing', () => {
    const html = render(search([]))
    expect(html).toContain('Nada nos últimos 90 dias')
    expect(html).toContain(
      'A IA não guardou nenhum trecho dessa pessoa nas reuniões e conversas que leu. Isso não desmente o relato: muita conduta acontece fora do que é gravado.',
    )
    expect(html).toContain('Buscar outra pessoa')
    expect(html).toContain('Busca feita por Rita Fictícia')
    expect(html).not.toContain('conversas nos últimos')
  })

  it('names the state of every finding', () => {
    const plain = finding()
    const items = [{ category: 'threat', quote: 'q', reason: 'r' }]
    expect(findingState(plain, false, null)).toEqual({ kind: 'locked' })
    expect(findingState({ ...plain, sealed: { ...plain.sealed, keyId: null } }, true, null)).toEqual({
      kind: 'no_key',
    })
    expect(findingState({ ...plain, sealed: { ...plain.sealed, envelope: null } }, true, null)).toEqual({
      kind: 'not_shared',
    })
    expect(findingState(plain, true, 'failed')).toEqual({ kind: 'unreadable' })
    expect(findingState(plain, true, null)).toEqual({ kind: 'missing' })
    expect(findingState(plain, true, items)).toEqual({ kind: 'shown', items })
  })

  it('renders the category, the literal quote and the reason once opened', () => {
    const html = renderToStaticMarkup(
      <FindingBlock
        finding={finding()}
        state={{
          kind: 'shown',
          items: [{ category: 'humiliation', quote: 'Frase literal.', reason: 'Expôs a colega.' }],
        }}
      />,
    )
    expect(html).toContain('Humilhação')
    expect(html).toContain('Frase literal.')
    expect(html).toContain('Motivo: Expôs a colega.')
  })

  it('opens only the entries where the person is the speaker, in the browser', async () => {
    const pair = generateKeyPair()
    const keyId = 'key-open'
    const subject = { kind: 'case' as const, id: 'c-open', field: 'findings' as const }
    const sealed = await sealFor(
      JSON.stringify({
        findings: [
          { at: 10, speakerId: rafael.id, category: 'threat', quote: 'Frase um.', reason: 'Motivo um.' },
          {
            at: 20,
            speakerId: 'p-other',
            category: 'humiliation',
            quote: 'Frase dois.',
            reason: 'Motivo dois.',
          },
        ],
      }),
      subject,
      [{ kind: 'recipient', id: keyId, publicKey: pair.publicKey }],
    )
    const ours = finding({
      sealed: {
        subject,
        ciphertext: sealed.ciphertext,
        keyId,
        envelope: sealed.envelopes[0]?.wrapped ?? null,
      },
    })
    const opened = await openFinding(ours, rafael.id, { keyId, privateKey: pair.privateKey })
    expect(opened).toEqual([{ category: 'threat', quote: 'Frase um.', reason: 'Motivo um.' }])
    expect(await openFinding(ours, 'p-nobody', { keyId, privateKey: pair.privateKey })).toBe('failed')
    expect(await openFinding(ours, rafael.id, { keyId, privateKey: generateKeyPair().privateKey })).toBe(
      'failed',
    )
    expect(toBase64Url(pair.publicKey)).not.toBe('')
  })

  it('reads the entries of a speaker and nothing else', () => {
    const text = JSON.stringify({
      findings: [
        { speakerId: 'a', category: 'threat', quote: 'q1', reason: 'r1' },
        { speakerId: 'b', category: 'threat', quote: 'q2', reason: 'r2' },
        { speakerId: null, category: 'threat', quote: 'q3', reason: 'r3' },
      ],
    })
    expect(itemsOf(text, 'a')).toEqual([{ category: 'threat', quote: 'q1', reason: 'r1' }])
    expect(itemsOf(text, 'c')).toBeNull()
    expect(itemsOf('not json', 'a')).toBeNull()
  })

  it('parses the contract of the search', () => {
    expect(contextSchema.parse(search([finding()])).results[0]?.findings).toHaveLength(1)
  })
})

describe('the access history with searches', () => {
  it('lists each search apart from the readers, with who searched and about whom', () => {
    const openings = [
      {
        person: rita,
        about: null,
        purpose: 'listening_report',
        allowed: true,
        at: '2026-12-17T13:00:00.000Z',
      },
      {
        person: rita,
        about: rafael,
        purpose: 'listening_context',
        allowed: true,
        at: '2026-12-17T14:00:00.000Z',
      },
    ]
    const { readers, searches } = groupOpenings(openings)
    expect(readers).toHaveLength(1)
    expect(readers[0]?.times).toBe(1)
    expect(searches.map((entry) => [entry.who, entry.about])).toEqual([['Rita Fictícia', 'Rafael Moreira']])
    const report = { ...exampleReport(exampleReportRows[0]?.id as string), openings }
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReportBody report={report} onSaved={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Rita Fictícia buscou o contexto de Rafael Moreira')
    expect(html).not.toContain('Ninguém abriu ainda.')
  })
})
