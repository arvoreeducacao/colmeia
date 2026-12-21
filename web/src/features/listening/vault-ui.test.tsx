import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { generateKeyPair, sealFor, toBase64Url } from '../../../../src/e2e/index.js'
import type { ReportDetail } from './api.js'
import { CasesTable } from './cases.js'
import type { Recovery } from './e2e-api.js'
import { exampleRecipientList, exampleReport, exampleReports } from './example-data.js'
import { HolderNotice, ReportsTable } from './inbox-page.js'
import { RecipientsBody } from './recipients-page.js'
import { compactCode, groupCode, RecoverySetupView, RequestCardView } from './recovery-pages.js'
import { openReport } from './report-open.js'
import { ReportBody } from './report-page.js'
import { KeyMismatchError } from './vault.js'
import {
  ChannelFingerprintLine,
  digitsOnly,
  holderAsideOf,
  holderNoticeOf,
  UnlockCardView,
  unlockProblemOf,
} from './vault-ui.js'

const now = new Date('2026-12-16T15:00:00.000Z')
const noop = () => {}

describe('the locked inbox', () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <ReportsTable reports={exampleReports()} filter="all" query="" now={now} locked />
    </MemoryRouter>,
  )

  it('lists only protocol, situation, source and date', () => {
    for (const heading of ['Protocolo', 'Situação', 'Entrada', 'Recebido em'])
      expect(html).toContain(`>${heading}</th>`)
    for (const heading of ['Quem relatou', 'Última mensagem']) expect(html).not.toContain(heading)
    expect(html).not.toContain('Anônimo')
  })

  it('shows every row once and counts what it shows', () => {
    expect(html.match(/<tr>/g)).toHaveLength(exampleReports().length + 1)
  })

  it('keeps the full table for a person who unlocked', () => {
    const unlocked = renderToStaticMarkup(
      <MemoryRouter>
        <ReportsTable reports={exampleReports()} filter="all" query="" now={now} />
      </MemoryRouter>,
    )
    expect(unlocked).toContain('Quem relatou')
    expect(unlocked).toContain('Última mensagem')
  })
})

describe('the conduct cases list', () => {
  const cases = [
    { id: 'c1', openedOn: '2026-12-16', source: 'Reunião gravada' },
    { id: 'c2', openedOn: '2026-12-10', source: null },
  ]
  const render = (unlocked: boolean) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <CasesTable cases={cases} unlocked={unlocked} />
      </MemoryRouter>,
    )

  it('counts the rows it shows and writes the date in the Colmeia format', () => {
    const html = render(false)
    expect(html).toContain('2 casos')
    expect(html).toContain('16 de dez')
    expect(html).toContain('Origem não informada')
    expect(html.match(/<tr>/g)).toHaveLength(cases.length + 1)
  })

  it('opens a case only after the unlock, and says so before', () => {
    expect(render(false)).not.toContain('/listening/cases/')
    expect(render(false)).toContain('Destrave para abrir')
    expect(render(true)).toContain('href="/listening/cases/c1"')
  })
})

describe('the unlock card', () => {
  const render = (problem: Parameters<typeof UnlockCardView>[0]['problem'], way: 'pin' | 'phrase' = 'pin') =>
    renderToStaticMarkup(
      <UnlockCardView
        way={way}
        secret=""
        onSecret={noop}
        busy={false}
        problem={problem}
        onSubmit={noop}
        onForgot={noop}
      />,
    )

  it('asks for the PIN, says how long it stays open and offers the way out', () => {
    const html = render(null)
    expect(html).toContain('Destrave para ler os relatos')
    expect(html).toContain('Fica destravado nesta aba até 15 minutos sem uso.')
    expect(html).toContain('>Destravar</button>')
    expect(html).toContain('Esqueci o PIN ou perdi o aparelho')
    expect(html).toContain('inputMode="numeric"')
  })

  it('names the wrong PIN under the field', () => {
    expect(render('wrong')).toContain('PIN incorreto')
  })

  it('warns loudly when the stored key does not match the one on the server', () => {
    const html = render('mismatch')
    expect(html).toContain('role="alert"')
    expect(html).toContain('A chave deste aparelho não confere com a da Colmeia')
  })

  it('asks for the phrase when the key has no passkey', () => {
    expect(render(null, 'phrase')).toContain('>Frase</label>')
  })

  it('maps failures to problems', () => {
    expect(unlockProblemOf(new KeyMismatchError())).toBe('mismatch')
    expect(unlockProblemOf(new Error('x'))).toBe('failed')
  })

  it('keeps only six digits of a PIN', () => {
    expect(digitsOnly('12a3 456789')).toBe('123456')
  })
})

describe('the unlocked report', () => {
  const sealedReport = async () => {
    const me = generateKeyPair()
    const base = exampleReport(exampleReports()[0]?.id as string)
    const subject = { kind: 'report' as const, id: base.id, field: 'content' }
    const sealed = await sealFor('Texto do relato aberto no navegador.', subject, [
      { kind: 'recipient', id: 'my-key', publicKey: me.publicKey },
    ])
    const report: ReportDetail = {
      ...base,
      content: '',
      sealed: {
        content: { ciphertext: sealed.ciphertext, envelope: sealed.envelopes[0]?.wrapped ?? null },
        reporter: null,
      },
      holders: {
        keyId: 'my-key',
        recipients: [{ keyId: 'my-key', personId: 'p1', publicKey: toBase64Url(me.publicKey) }],
        recovery: null,
        reporter: null,
      },
    }
    return { report, me }
  }

  it('opens the content in the browser with the unlocked key', async () => {
    const { report, me } = await sealedReport()
    const opened = await openReport(report, { keyId: 'my-key', privateKey: me.privateKey })
    expect(opened.content).toEqual({ kind: 'text', text: 'Texto do relato aberto no navegador.' })
  })

  it('shows a locked piece while the key is locked and a shared-later note when no envelope exists', async () => {
    const { report, me } = await sealedReport()
    expect((await openReport(report, null)).content).toEqual({ kind: 'locked' })
    const unshared: ReportDetail = {
      ...report,
      sealed: {
        reporter: null,
        content: { ciphertext: report.sealed?.content?.ciphertext ?? '', envelope: null },
      },
    }
    expect((await openReport(unshared, { keyId: 'my-key', privateKey: me.privateKey })).content).toEqual({
      kind: 'unshared',
    })
  })

  it('does not open a piece that another key sealed', async () => {
    const { report } = await sealedReport()
    const stranger = generateKeyPair()
    expect((await openReport(report, { keyId: 'my-key', privateKey: stranger.privateKey })).content).toEqual({
      kind: 'failed',
    })
  })

  it('renders the trancado note instead of an empty report while sealed text is not open', async () => {
    const { report } = await sealedReport()
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReportBody report={report} onSaved={noop} />
      </MemoryRouter>,
    )
    expect(html).toContain('Trancado. Destrave para ler.')
    expect(html).toContain('Destrave para responder.')
  })

  it('replies in plain text only while no reader has a key', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <ReportBody report={exampleReport(exampleReports()[0]?.id as string)} onSaved={noop} />
      </MemoryRouter>,
    )
    expect(html).not.toContain('Destrave para responder.')
    expect(html).toContain('Enviar resposta')
  })
})

describe('the recovery holder pages', () => {
  const request: Recovery['requests'][number] = {
    id: 'r1',
    person: { id: 'p1', name: 'Renato' },
    keyId: 'k1',
    publicKey: 'pk',
    fingerprint: 'ab12-cd34',
    device: 'Chrome no macOS',
    createdAt: '2026-12-16T15:30:00.000Z',
  }

  it('shows the request, where it came from, and the warning before the button', () => {
    const html = renderToStaticMarkup(
      <RequestCardView
        request={request}
        code=""
        onCode={noop}
        state={{ kind: 'idle' }}
        onGive={noop}
        onDecline={noop}
      />,
    )
    expect(html).toContain('Devolver o acesso de Renato')
    expect(html).toContain('em Chrome no macOS')
    expect(html).toContain('O código abre os relatos. Ele fica só nesta aba e some ao fechar.')
    expect(html).toContain('Confirme com Renato, por voz ou pessoalmente')
    expect(html).toContain('>Recusar o pedido</button>')
    expect(html).toContain('>Devolver o acesso</button>')
    expect(html.indexOf('Confirme com Renato')).toBeLessThan(html.indexOf('>Devolver o acesso</button>'))
  })

  it('names a wrong code under the field', () => {
    const html = renderToStaticMarkup(
      <RequestCardView
        request={request}
        code="AAAA"
        onCode={noop}
        state={{ kind: 'problem', problem: 'codeWrong' }}
        onGive={noop}
        onDecline={noop}
      />,
    )
    expect(html).toContain('Este código não confere com a chave de recuperação.')
  })

  it('groups the typed code in fours and keeps only letters and digits', () => {
    expect(groupCode('abcd efgh-ijkl')).toBe('ABCD-EFGH-IJKL')
    expect(compactCode(`${'A'.repeat(40)}`)).toHaveLength(32)
  })

  const setup = (problem: 'unchecked' | 'failed' | null, confirmed = false) =>
    renderToStaticMarkup(
      <RecoverySetupView
        code="ABCD-EFGH"
        replaces={false}
        confirmed={confirmed}
        onConfirmed={noop}
        problem={problem}
        busy={false}
        copied={false}
        onCopy={noop}
        onDownload={noop}
        onFinish={noop}
      />,
    )

  it('keeps Concluir enabled and shows the error under the box when it is unchecked', () => {
    const html = setup('unchecked')
    expect(html).toContain('Marque a caixa depois de guardar o código.')
    expect(html).toMatch(/<button[^>]*>Concluir<\/button>/)
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Concluir/)
    expect(html).toContain('Baixar em arquivo')
    expect(html).toContain('Copiar')
  })

  it('shows no error before the first try', () => {
    expect(setup(null)).not.toContain('Marque a caixa')
  })

  it('tells the holder about requests and about a missing code', () => {
    const holder = (requests: Recovery['requests'], key: Recovery['key']): Recovery => ({
      holder: { id: 'h', name: 'Lia' },
      canManage: false,
      isHolder: true,
      key,
      requests,
    })
    const key = { id: 'k', publicKey: 'p', fingerprint: 'f', uses: 0, createdAt: '2026-12-01T12:00:00.000Z' }
    const render = (recovery: Recovery | null) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <HolderNotice recovery={recovery} />
        </MemoryRouter>,
      )
    expect(render(holder([request], key))).toContain('1 pedido de recuperação espera você')
    expect(render(holder([], null))).toContain('Gerar o código')
    expect(render(holder([], key))).toBe('')
    expect(render(null)).toBe('')
  })
})

describe('the recipients settings', () => {
  const list = exampleRecipientList()
  const withKeys = {
    ...list,
    recipients: list.recipients.map((person, index) =>
      person ? { ...person, key: index === 0 ? { fingerprint: 'aaaa-bbbb' } : null } : null,
    ),
  }
  const recovery: Recovery = {
    holder: { id: 'h', name: 'Lia' },
    canManage: true,
    isHolder: false,
    key: { id: 'k', publicKey: 'p', fingerprint: 'f', uses: 2, createdAt: '2026-12-16T12:00:00.000Z' },
    requests: [],
  }
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <RecipientsBody list={withKeys} candidates={[]} onSaved={noop} recovery={recovery} onRecovery={noop} />
    </MemoryRouter>,
  )

  it('shows who already created a key and who still has to', () => {
    expect(html).toContain('class="ls-th-help">Chave')
    expect(html).toContain('Chave criada')
    expect(html).toContain('Falta criar a chave')
    expect(html).toContain('Lê os relatos depois de criar a chave e de alguém da lista destravar.')
  })

  it('shows who keeps the recovery code, when it was made and how often it was used', () => {
    expect(html).toContain('Recuperação')
    expect(html).toContain('Lia')
    expect(html).toContain('Gerado em 16 de dezembro de 2026')
    expect(html).toContain('Usado 2 vezes')
    expect(html).toContain('Trocar quem guarda')
  })
})

describe('the key setup promise about the recovery code', () => {
  const holder = { id: 'p5', name: 'Rita Guarda' }

  it('promises the way back only after the holder made the code', () => {
    expect(holderNoticeOf(holder, true)).toContain('Rita Guarda guarda o código de recuperação e devolve')
    expect(holderAsideOf(holder, true)).toBe('Se esquecer o PIN, Rita Guarda devolve o seu acesso.')
  })

  it('says the code does not exist yet while the holder has not made it', () => {
    for (const line of [holderNoticeOf(holder, false), holderAsideOf(holder, false)]) {
      expect(line).toContain('Rita Guarda')
      expect(line).toContain('ainda não')
      expect(line).not.toContain('devolve')
    }
  })

  it('says nobody keeps the code when there is no holder', () => {
    expect(holderNoticeOf(null, true)).toContain('Ninguém guarda o código de recuperação')
    expect(holderAsideOf(null, false)).toBe('Ninguém guarda o código de recuperação ainda.')
  })
})

describe('the channel key fingerprint line', () => {
  it('shows the fingerprint the browser checked', () => {
    const html = renderToStaticMarkup(
      <ChannelFingerprintLine channel={{ kind: 'verified', fingerprint: 'ab12-cd34-ef56-7890-1234' }} />,
    )
    expect(html).toContain('Impressão digital da chave do áudio das reuniões:')
    expect(html).toContain('<code>ab12-cd34-ef56-7890-1234</code>')
  })

  it('warns instead of showing a fingerprint when the key does not match', () => {
    const html = renderToStaticMarkup(<ChannelFingerprintLine channel={{ kind: 'mismatch' }} />)
    expect(html).toContain('role="alert"')
    expect(html).not.toContain('<code>')
  })

  it('renders nothing while there is no key to show', () => {
    expect(renderToStaticMarkup(<ChannelFingerprintLine channel={null} />)).toBe('')
  })
})
