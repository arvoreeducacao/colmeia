import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { groupConductAlerts } from '../leadership/api.js'
import { conductAlertsExample } from '../leadership/example-data.js'
import { feature as settingsFeature } from '../settings/feature.js'
import {
  addRecipient,
  ListeningRequestError,
  type Recipients,
  recipientsSchema,
  removeRecipient,
  replyToReport,
  reportDetailSchema,
  reportSummarySchema,
  setReportStatus,
} from './api.js'
import { ConductAlerts, reasonOf, reasonState } from './conduct-alerts.js'
import { exampleRecipientList, exampleReport, exampleReportRows, exampleReports } from './example-data.js'
import { feature } from './feature.js'
import { ReportsTable } from './inbox-page.js'
import { type Candidate, candidatesFor, RecipientsBody, recipientSince } from './recipients-page.js'
import { detailSituation, groupOpenings, ReportBody } from './report-page.js'
import { countByFilter, daysSince, filterReports, needsAnswer, situationOf, sortReports } from './view.js'

const now = new Date('2026-12-16T15:00:00.000Z')

const session = (roles: Session['roles']): Session => ({ ...fixtureSession, roles })

const table = (filter: 'open' | 'closed' | 'all', query = '', reports = exampleReports()) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ReportsTable reports={reports} filter={filter} query={query} now={now} />
    </MemoryRouter>,
  )

const protocols = (reports: ReturnType<typeof exampleReports>) => reports.map((report) => report.protocol)

describe('listening inbox', () => {
  it('shows only unseen conduct alerts to who receives the channel, with where they are and never what was said', () => {
    const alerts = conductAlertsExample()
    const html = renderToStaticMarkup(<ConductAlerts alerts={alerts} onSeen={() => {}} />)
    expect(html).toContain('Rodrigo Saldanha e Otto Rezende')
    expect(html).toContain('no minuto 22:05')
    expect(html).toContain('Marcar como visto')
    expect(html).toContain('Só quem recebe o canal de escuta vê')
    const seen = alerts.map((alert) => ({ ...alert, seenAt: alert.raisedAt }))
    expect(renderToStaticMarkup(<ConductAlerts alerts={seen} onSeen={() => {}} />)).toBe('')
  })

  it('shows the category and the reason of an alert that is not sealed end to end', () => {
    const html = renderToStaticMarkup(<ConductAlerts alerts={conductAlertsExample()} onSeen={() => {}} />)
    expect(html).toContain('Humilhação')
    expect(html).toContain('Rodrigo ridiculariza Otto diante do grupo')
    expect(html).not.toContain('Destrave para ver o motivo')
  })

  const sealedAlert = (keyId: string | null, envelope: string | null) => {
    const [alert] = conductAlertsExample() as [ReturnType<typeof conductAlertsExample>[number]]
    return {
      ...alert,
      category: null,
      reason: null,
      sealed: {
        subject: { kind: 'case' as const, id: 'case-1', field: 'findings' },
        ciphertext: 'e2e1.x',
        keyId,
        envelope,
      },
    }
  }

  it('asks to unlock before showing the reason of an alert sealed end to end', () => {
    const html = renderToStaticMarkup(
      <ConductAlerts alerts={[sealedAlert('key-1', 'wrapped')]} onSeen={() => {}} />,
    )
    expect(html).toContain('O motivo fica trancado. Destrave o cofre para ler.')
    expect(html).not.toContain('Humilhação')
    expect(html).not.toContain('ridiculariza')
  })

  it('asks to create the key when the person has none yet', () => {
    const html = renderToStaticMarkup(<ConductAlerts alerts={[sealedAlert(null, null)]} onSeen={() => {}} />)
    expect(html).toContain('O motivo fica trancado. Crie a sua chave para ler.')
    expect(html).not.toContain('Destrave o cofre')
  })

  it('says plainly when an alert has no reason', () => {
    const [alert] = conductAlertsExample() as [ReturnType<typeof conductAlertsExample>[number]]
    const html = renderToStaticMarkup(
      <ConductAlerts alerts={[{ ...alert, category: null, reason: null }]} onSeen={() => {}} />,
    )
    expect(html).toContain('A IA não registrou o motivo.')
  })

  it('names the state of every reason', () => {
    const plain = (conductAlertsExample() as [ReturnType<typeof conductAlertsExample>[number]])[0]
    const opened = { category: 'threat', reason: 'Motivo.' }
    expect(reasonState(plain, false, null)).toEqual({
      kind: 'shown',
      reason: { category: 'humiliation', reason: plain.reason },
    })
    expect(reasonState({ ...plain, reason: null }, false, null)).toEqual({ kind: 'missing' })
    expect(reasonState(sealedAlert('key-1', 'wrapped'), false, null)).toEqual({ kind: 'locked' })
    expect(reasonState(sealedAlert(null, null), true, null)).toEqual({ kind: 'no_key' })
    expect(reasonState(sealedAlert('key-1', null), true, null)).toEqual({ kind: 'not_shared' })
    expect(reasonState(sealedAlert('key-1', 'wrapped'), true, 'failed')).toEqual({ kind: 'unreadable' })
    expect(reasonState(sealedAlert('key-1', 'wrapped'), true, opened)).toEqual({
      kind: 'shown',
      reason: opened,
    })
  })

  it('shows one row for a conversation, with the first moment and how many moments it has', () => {
    const [alert] = conductAlertsExample() as [ReturnType<typeof conductAlertsExample>[number]]
    const alerts = [
      { ...alert, id: 'a', atSecond: 900, moments: [900] },
      { ...alert, id: 'b', atSecond: 300, moments: [300] },
      { ...alert, id: 'c', atSecond: 600, moments: [600] },
      { ...alert, id: 'd', conversationId: 'other', atSecond: 60, moments: [60] },
    ]
    const grouped = groupConductAlerts(alerts)
    expect(grouped).toHaveLength(2)
    expect(grouped[0]).toMatchObject({ atSecond: 300, moments: [300, 600, 900], ids: ['a', 'b', 'c'] })
    const html = renderToStaticMarkup(<ConductAlerts alerts={alerts} onSeen={() => {}} />)
    expect(html.match(/Rodrigo Saldanha e Otto Rezende/g)).toHaveLength(2)
    expect(html).toContain('3 trechos')
    expect(html).toContain('no minuto 05:00')
    expect(html.match(/Marcar como visto/g)).toHaveLength(2)
  })

  it('counts a conversation once while any of its alerts is unseen', () => {
    const [alert] = conductAlertsExample() as [ReturnType<typeof conductAlertsExample>[number]]
    const grouped = groupConductAlerts([
      { ...alert, id: 'a', seenAt: '2026-12-18T10:00:00Z' },
      { ...alert, id: 'b', atSecond: 99, moments: [99] },
    ])
    expect(grouped).toHaveLength(1)
    expect(grouped[0]).toMatchObject({ seenAt: null, ids: ['b'] })
  })

  it('reads the reason of the second the alert points at', () => {
    const text = JSON.stringify({
      findings: [
        { at: 10, category: 'threat', reason: 'Primeiro.' },
        { at: 20, category: 'humiliation', reason: 'Segundo.' },
      ],
    })
    expect(reasonOf(text, 20)).toEqual({ category: 'humiliation', reason: 'Segundo.' })
    expect(reasonOf(text, 99)).toEqual({ category: 'threat', reason: 'Primeiro.' })
    expect(reasonOf('not json', 20)).toBeNull()
  })

  it('parses every example with the contract schema', () => {
    for (const report of exampleReports()) expect(reportSummarySchema.parse(report)).toEqual(report)
  })

  it('shows the menu entry only to recipients, in the menu they already use', () => {
    const peopleTeam = renderSignedIn('/listening', session(['employee', 'people_team']), [feature])
    expect(peopleTeam).not.toContain('href="/listening"')
    const recipientInPeopleTeam = renderSignedIn(
      '/listening',
      session(['employee', 'people_team', 'listening_recipient']),
      [feature],
    )
    expect(recipientInPeopleTeam).toContain('href="/listening"')
    const recipient = renderSignedIn('/listening', session(['employee', 'listening_recipient']), [feature])
    expect(recipient).toContain('href="/listening"')
    expect(recipient).toContain('Canal de escuta')
  })

  it('holds the place of the tab counts while the reports load', () => {
    const html = renderSignedIn('/listening', session(['employee', 'listening_recipient']), [feature])
    expect(html.match(/<i class="sk-bone e-choice-count-bone" aria-hidden="true"><\/i>/g)).toHaveLength(3)
  })

  it('reads a report as new until someone answers, and waiting when the reporter wrote last', () => {
    expect(situationOf({ status: 'received', lastMessageFrom: null })).toBe('new')
    expect(situationOf({ status: 'received', lastMessageFrom: 'reporter' })).toBe('new')
    expect(situationOf({ status: 'in_review', lastMessageFrom: 'reporter' })).toBe('waiting')
    expect(situationOf({ status: 'in_review', lastMessageFrom: 'recipient' })).toBe('in_review')
    expect(situationOf({ status: 'in_review', lastMessageFrom: null })).toBe('in_review')
    expect(situationOf({ status: 'closed', lastMessageFrom: 'reporter' })).toBe('closed')
    expect(exampleReports().filter(needsAnswer)).toHaveLength(3)
  })

  it('puts the reports that wait longest for an answer first and the closed ones last', () => {
    expect(protocols(sortReports(exampleReports()))).toEqual([
      'W3PE-8HUS',
      'B4TR-9WNE',
      'KP7M-Q2XH',
      'H8ZC-3FLD',
      'M2QY-6RJA',
      'T9GN-4KVB',
    ])
  })

  it('counts the days in Brasília, so a message late at night is still that day', () => {
    expect(daysSince('2026-12-14', now)).toBe(2)
    expect(daysSince('2026-12-16', new Date('2026-12-17T02:30:00.000Z'))).toBe(0)
  })

  it('filters by situation and finds a protocol typed in any case, with or without the dash', () => {
    const reports = exampleReports()
    expect(countByFilter(reports)).toEqual({ open: 4, closed: 2, all: 6 })
    expect(protocols(filterReports(reports, 'closed', ''))).toEqual(['M2QY-6RJA', 'T9GN-4KVB'])
    expect(protocols(filterReports(reports, 'all', 'b4tr9w'))).toEqual(['B4TR-9WNE'])
    expect(protocols(filterReports(reports, 'open', 'm2qy-6rja'))).toEqual([])
  })

  it('links each row to the report and never shows who reported', () => {
    const html = table('all')
    expect(html).toContain('href="/listening/reports/6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f02"')
    expect(html).toContain('Espera resposta')
    expect(html).toContain('há 2 dias')
    expect(html).toContain('Com nome')
    expect(html).not.toContain('Nina')
    expect(html).not.toContain('Hugo')
  })

  it('explains an empty tab and a protocol that matches nothing', () => {
    expect(table('open', '', [])).toContain('Nenhum relato aberto')
    expect(table('all', 'ZZZZ')).toContain('Nenhum protocolo com esse código')
  })
})

const reportHtml = (id: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ReportBody report={exampleReport(id)} onSaved={() => {}} />
    </MemoryRouter>,
  )

const ids = Object.fromEntries(exampleReportRows.map((row) => [row.protocol, row.id])) as Record<
  string,
  string
>

let calls: { path: string; init?: RequestInit }[] = []

const answer = (status: number, body: unknown) =>
  (async (path: string, init?: RequestInit) => {
    calls.push({ path, init })
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch

describe('listening report page', () => {
  it('parses every example report with the contract schema', () => {
    for (const row of exampleReportRows) {
      const report = exampleReport(row.id)
      expect(reportDetailSchema.parse(report)).toEqual(report)
    }
  })

  it('registers the report route the Slack notices link to', () => {
    const html = renderSignedIn(
      `/listening/reports/${ids['B4TR-9WNE']}`,
      session(['employee', 'listening_recipient']),
      [feature],
    )
    expect(html).toContain('Canal de escuta')
    expect(html).toContain('aria-current="page">Relato</h1>')
    expect(html).toContain('sk-thread-wrap')
  })

  it('shows the report, the conversation and who wrote each message, never a name for an anonymous reporter', () => {
    const html = reportHtml(ids['B4TR-9WNE'] as string)
    expect(html).toContain('Recebi um pedido para registrar horas')
    expect(html).toContain('Marta Quintela')
    expect(html).toContain('Quem relatou')
    expect(html).toContain('Anônimo')
    expect(html).toContain('A Colmeia não sabe quem é, então não avisa.')
    expect(html).toContain('Encerrar relato')
    expect(detailSituation(exampleReport(ids['B4TR-9WNE'] as string))).toBe('waiting')
  })

  it('tells a named reporter is notified, and that answering a closed report reopens it', () => {
    const named = reportHtml(ids['H8ZC-3FLD'] as string)
    expect(named).toContain('Com o nome de Nina Castro')
    expect(named).toContain('recebe um aviso no Slack, sem o texto da resposta')
    const closed = reportHtml(ids['M2QY-6RJA'] as string)
    expect(closed).toContain('Responder reabre o relato.')
    expect(closed).toContain('Reabrir relato')
    expect(closed).toContain('Encerrado em 5 de dez')
    const fresh = reportHtml(ids['KP7M-Q2XH'] as string)
    expect(fresh).toContain('Marcar em análise')
    expect(fresh).toContain('Ninguém respondeu ainda.')
  })

  it('groups the openings by person and lists refused attempts apart', () => {
    const { readers, refused } = groupOpenings(exampleReport(ids['B4TR-9WNE'] as string).openings)
    expect(readers.map((reader) => [reader.name, reader.times])).toEqual([
      ['Marta Quintela', 2],
      ['Cecília Moura', 1],
    ])
    expect(refused.map((attempt) => attempt.person?.name)).toEqual(['Jorge Antunes'])
    expect(reportHtml(ids['B4TR-9WNE'] as string)).toContain('Tentativa recusada')
  })

  it('posts the reply and the situation to the contract routes and reads the report back', async () => {
    calls = []
    const report = exampleReport(ids['KP7M-Q2XH'] as string)
    await replyToReport(report.id, 'Recebemos.', answer(201, report))
    await setReportStatus(report.id, 'closed', answer(200, report))
    expect(calls.map((call) => [call.path, call.init?.method, call.init?.body])).toEqual([
      [`/api/listening/reports/${report.id}/messages`, 'POST', JSON.stringify({ text: 'Recebemos.' })],
      [`/api/listening/reports/${report.id}/status`, 'POST', JSON.stringify({ status: 'closed' })],
    ])
  })

  it('keeps the status and the error code of a refused write', async () => {
    const refusal = replyToReport('x', 'oi', answer(403, { error: 'forbidden' }))
    await expect(refusal).rejects.toBeInstanceOf(ListeningRequestError)
    await expect(refusal).rejects.toMatchObject({ status: 403, code: 'forbidden' })
  })
})

const recipientsHtml = (list: Recipients, candidates: readonly Candidate[] = []) =>
  renderToStaticMarkup(<RecipientsBody list={list} candidates={candidates} onSaved={() => {}} />)

describe('listening recipients', () => {
  it('parses the example list with the contract schema', () => {
    const list = exampleRecipientList()
    expect(recipientsSchema.parse(list)).toEqual(list)
  })

  it('adds the tab to the settings of the people team and loads in the shape of the list', () => {
    const html = renderSignedIn('/settings/listening', session(['employee', 'people_team']), [
      feature,
      settingsFeature,
    ])
    expect(html).toContain('Configurações')
    expect(html).toContain('href="/settings/flows"')
    expect(html).toContain('href="/settings/listening"')
    expect(html).toContain('sk-table-wrap')
    const flows = renderSignedIn('/settings/flows', session(['employee', 'people_team']), [
      feature,
      settingsFeature,
    ])
    expect(flows).toContain('href="/settings/listening"')
  })

  it('dates each recipient from the last time they entered the list', () => {
    const list = exampleRecipientList()
    const [marta, cecilia] = list.recipients
    expect(recipientSince(list.changes, marta?.id as string)).toBe('2026-11-20T11:55:00.000Z')
    expect(recipientSince(list.changes, cecilia?.id as string)).toBe('2026-12-03T14:10:00.000Z')
    expect(recipientSince(list.changes, 'someone-else')).toBeNull()
  })

  it('offers only people outside the list, in alphabetical order, with their team', () => {
    const [marta] = exampleRecipientList().recipients
    const people: Candidate[] = [
      { id: 'p-2', name: 'Úrsula Prado', teamName: null },
      { id: marta?.id as string, name: marta?.name as string, teamName: 'Gente' },
      { id: 'p-1', name: 'Álvaro Lins', teamName: 'Produto' },
    ]
    expect(candidatesFor(people, [marta ?? null, null])).toEqual([
      { value: 'p-1', label: 'Álvaro Lins · Produto' },
      { value: 'p-2', label: 'Úrsula Prado' },
    ])
  })

  it('lets the people team add and remove, and shows the history of changes', () => {
    const html = recipientsHtml(exampleRecipientList())
    expect(html).toContain('Quem recebe os relatos')
    expect(html).toContain('Marta Quintela')
    expect(html).toContain('20 de novembro de 2026')
    expect(html).toContain('Adicionar')
    expect(html).toContain('aria-label="Tirar Cecília Moura da lista"')
    expect(html).toContain('Saiu da lista')
    expect(html).toContain('Glória Sampaio')
  })

  it('shows the list without changes to a recipient outside the people team', () => {
    const html = recipientsHtml({ ...exampleRecipientList(), canManage: false })
    expect(html).toContain('Só o time de Gente e quem administra a Colmeia mudam esta lista.')
    expect(html).not.toContain('Adicionar')
    expect(html).not.toContain('Tirar')
  })

  it('warns that an empty list closes the channel', () => {
    const html = recipientsHtml({ recipients: [], changes: [], canManage: true })
    expect(html).toContain('Ninguém recebe os relatos ainda')
    expect(html).toContain('Nenhuma mudança ainda.')
  })

  it('puts and deletes the person on the contract routes and reads the list back', async () => {
    calls = []
    const list = exampleRecipientList()
    await addRecipient('p 1', answer(200, list))
    await removeRecipient('p-2', answer(200, list))
    expect(calls.map((call) => [call.path, call.init?.method])).toEqual([
      ['/api/listening/recipients/p%201', 'PUT'],
      ['/api/listening/recipients/p-2', 'DELETE'],
    ])
    await expect(addRecipient('gone', answer(404, { error: 'not_found' }))).rejects.toMatchObject({
      status: 404,
    })
  })
})
