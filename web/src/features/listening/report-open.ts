import { openFor, type SealSubject } from '../../../../src/e2e/index.js'
import type { ReportDetail } from './api.js'
import type { VaultSession } from './vault-session.js'

export type Piece =
  { kind: 'text'; text: string } | { kind: 'locked' } | { kind: 'unshared' } | { kind: 'failed' }

export type Opened = { content: Piece; reporterId: string | null; messages: Record<string, Piece> }

async function openPiece(
  ciphertext: string,
  envelope: string | null,
  subject: SealSubject,
  session: VaultSession | null,
): Promise<Piece> {
  if (!session) return { kind: 'locked' }
  if (!envelope) return { kind: 'unshared' }
  try {
    const text = await openFor(
      ciphertext,
      envelope,
      subject,
      { kind: 'recipient', id: session.keyId },
      session.privateKey,
    )
    return { kind: 'text', text }
  } catch {
    return { kind: 'failed' }
  }
}

export function legacyOpened(report: ReportDetail): Opened {
  return {
    content: report.sealed?.content ? { kind: 'locked' } : { kind: 'text', text: report.content },
    reporterId: null,
    messages: Object.fromEntries(
      report.messages.map((message) => [
        message.id,
        message.sealed ? ({ kind: 'locked' } as Piece) : ({ kind: 'text', text: message.text } as Piece),
      ]),
    ),
  }
}

export async function openReport(report: ReportDetail, session: VaultSession | null): Promise<Opened> {
  const sealedContent = report.sealed?.content
  const sealedReporter = report.sealed?.reporter
  const [content, reporter, messages] = await Promise.all([
    sealedContent
      ? openPiece(
          sealedContent.ciphertext,
          sealedContent.envelope,
          { kind: 'report', id: report.id, field: 'content' },
          session,
        )
      : Promise.resolve<Piece>({ kind: 'text', text: report.content }),
    sealedReporter
      ? openPiece(
          sealedReporter.ciphertext,
          sealedReporter.envelope,
          { kind: 'report', id: report.id, field: 'reporter' },
          session,
        )
      : Promise.resolve<Piece | null>(null),
    Promise.all(
      report.messages.map(
        async (message) =>
          [
            message.id,
            message.sealed
              ? await openPiece(
                  message.sealed,
                  message.envelope ?? null,
                  { kind: 'message', id: message.id, field: 'text' },
                  session,
                )
              : ({ kind: 'text', text: message.text } as Piece),
          ] as const,
      ),
    ),
  ])
  return {
    content,
    reporterId: reporter?.kind === 'text' ? reporter.text : null,
    messages: Object.fromEntries(messages),
  }
}
