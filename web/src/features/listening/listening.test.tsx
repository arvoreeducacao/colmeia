import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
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
import { ConductAlerts } from './conduct-alerts.js'
import { exampleRecipientList, exampleReport, exampleReportRows, exampleReports } from './example-data.js'
import { feature } from './feature.js'
import { ReportsTable } from './inbox-page.js'
import { isPasskeyRequired, type PasskeyMode, passkeyModeOf } from './passkey-api.js'
import { PasskeyPromptView, type PromptState } from './passkey-prompt.js'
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

describe('listening passkey prompt', () => {
  const prompt = (mode: PasskeyMode, state: PromptState = 'idle') =>
    renderToStaticMarkup(<PasskeyPromptView mode={mode} state={state} onStart={() => {}} />)

  it('asks to create the first passkey, with one primary button', () => {
    const html = prompt('create')
    expect(html).toContain('Crie a chave de acesso deste aparelho')
    expect(html).toContain('Criar a chave de acesso')
    expect(html.match(/<button/g)).toHaveLength(1)
    expect(html).toContain('e-btn-primary')
  })

  it('asks to confirm with the passkey when the person already has one', () => {
    const html = prompt('confirm')
    expect(html).toContain('Confirmar com a chave de acesso')
    expect(html.match(/<button/g)).toHaveLength(1)
  })

  it('says the window closed and offers no button', () => {
    const html = prompt('closed')
    expect(html).toContain('O prazo para criar a chave de acesso acabou')
    expect(html).not.toContain('<button')
  })

  it('disables the button while the device answers and explains a cancel or a failure', () => {
    expect(prompt('confirm', 'busy')).toContain('disabled')
    expect(prompt('confirm', 'cancelled')).toContain('Você cancelou')
    expect(prompt('confirm', 'failed')).toContain('Não conseguimos confirmar')
  })

  it('picks the mode from the status the API gives', () => {
    const base = { fresh: false, passkeys: [] }
    expect(passkeyModeOf({ ...base, registered: true, canRegister: false })).toBe('confirm')
    expect(passkeyModeOf({ ...base, registered: false, canRegister: true })).toBe('create')
    expect(passkeyModeOf({ ...base, registered: false, canRegister: false })).toBe('closed')
  })

  it('tells the passkey requirement apart from any other refusal', () => {
    expect(isPasskeyRequired(new ApiError(403, '/api/listening/reports', 'passkey_required'))).toBe(true)
    expect(isPasskeyRequired(new ApiError(403, '/api/listening/reports', 'forbidden'))).toBe(false)
    expect(isPasskeyRequired(new ListeningRequestError(403, 'passkey_required'))).toBe(true)
    expect(isPasskeyRequired(new Error('boom'))).toBe(false)
  })
})
