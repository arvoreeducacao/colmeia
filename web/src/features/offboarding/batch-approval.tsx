import { useCallback, useState } from 'react'
import { z } from 'zod'
import { ApiError } from '../../api/fetch-json.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { flowsApi, loadOpenRequests, type OpenRequest } from '../admission/api.js'
import { nameInTitle } from '../admission/view.js'
import { loadDetails } from './api.js'
import { messages } from './messages.js'

const text = messages.batch

export type PendingApproval =
  | { kind: 'plan'; requestId: string; name: string; steps: number; accessesEnd: string | null }
  | { kind: 'exit'; requestId: string; stepKey: string; name: string; lastDay: string | null }

export type ExitFacts = { exitType: string | null; reason: string | null }

const MAX_REASON = 40

const shortType: Record<string, string> = {
  'Demissão pela empresa': 'sem justa causa',
  'Pedido de demissão': 'pedido da pessoa',
  'Fim de contrato': 'fim de contrato',
  'Acordo entre as partes': 'acordo',
  'Demissão por justa causa': 'justa causa',
}

const exitOutput = z.object({ lastDay: z.string() })

export function pendingApprovals(requests: readonly OpenRequest[]): PendingApproval[] {
  const pending: PendingApproval[] = []
  for (const request of requests) {
    if (request.kind !== 'offboarding') continue
    const name = nameInTitle(request.title)
    if (request.status === 'awaiting_plan_approval' && request.canDecidePlan) {
      const accesses = request.steps.find((step) =>
        ['request_revoke', 'end_contract'].includes(step.definition.action ?? ''),
      )
      pending.push({
        kind: 'plan',
        requestId: request.id,
        name,
        steps: request.steps.length,
        accessesEnd: accesses?.dueDate ?? null,
      })
      continue
    }
    for (const step of request.steps) {
      if (step.status !== 'awaiting_approval' || !step.canDecide) continue
      if (step.definition.action !== 'draft_exit') continue
      pending.push({
        kind: 'exit',
        requestId: request.id,
        stepKey: step.key,
        name,
        lastDay: exitOutput.safeParse(step.output).data?.lastDay ?? null,
      })
    }
  }
  return pending
}

export const approvalKey = (item: PendingApproval) =>
  item.kind === 'plan' ? `${item.requestId}:plan` : `${item.requestId}:${item.stepKey}`

const shortDate = (date: string) => formatCalendarDate(date, 'short')

export function approvalDetail(
  item: PendingApproval,
  facts?: ExitFacts,
): { line: string; full: string | null } {
  if (item.kind === 'plan') {
    const parts = [text.plan, plural(item.steps, text.steps)]
    const line = item.accessesEnd
      ? `${parts.join(' · ')}, ${interpolate(text.accessesEnd, { date: shortDate(item.accessesEnd) })}`
      : parts.join(' · ')
    return { line, full: null }
  }
  const reason = facts?.reason?.trim() || null
  const short =
    reason && reason.length > MAX_REASON ? `${reason.slice(0, MAX_REASON - 1).trimEnd()}…` : reason
  const parts = [
    text.exit,
    facts?.exitType ? (shortType[facts.exitType] ?? facts.exitType.toLowerCase()) : null,
    short ? short.charAt(0).toLowerCase() + short.slice(1) : null,
    item.lastDay ? shortDate(item.lastDay) : null,
  ].filter(Boolean)
  return { line: parts.join(' · '), full: reason && reason !== short ? reason : null }
}

export async function approve(item: PendingApproval, fetcher: typeof fetch = fetch): Promise<void> {
  const base = `${flowsApi}/requests/${encodeURIComponent(item.requestId)}`
  const path =
    item.kind === 'plan'
      ? `${base}/plan/approve`
      : `${base}/steps/${encodeURIComponent(item.stepKey)}/approve`
  const response = await fetcher(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: '{}',
  })
  if (!response.ok) throw new ApiError(response.status, path)
}

const hourOf = (date: Date) =>
  date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })

export function BatchApproval({ onApproved }: { onApproved: () => void }) {
  const [version, setVersion] = useState(0)
  const load = useCallback(
    async (signal: AbortSignal) => {
      const data = await loadOpenRequests(signal)
      const exits = pendingApprovals(data.requests).filter((item) => item.kind === 'exit')
      const facts: Record<string, ExitFacts> = {}
      await Promise.all(
        exits.map(async (item) => {
          const details = await loadDetails(item.requestId, signal)
          if (details) facts[item.requestId] = { exitType: details.exitType, reason: details.reason }
        }),
      )
      return { ...data, facts, version }
    },
    [version],
  )
  const open = useResource(load)
  const [dialog, setDialog] = useState(false)
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  if (open.status !== 'ready') return null
  const pending = pendingApprovals(open.data.requests)
  if (pending.length < 2 && !done) return null
  const chosen = pending.filter((item) => !skipped.has(approvalKey(item)))
  const confirm = async () => {
    if (chosen.length === 0) {
      setError(text.noneChosen)
      return
    }
    setBusy(true)
    setError(null)
    const failed: string[] = []
    for (const item of chosen) {
      try {
        await approve(item)
      } catch {
        failed.push(item.name)
      }
    }
    setBusy(false)
    if (failed.length > 0) {
      setError(interpolate(text.failed, { names: failed.join(', ') }))
      setVersion((value) => value + 1)
      onApproved()
      return
    }
    setDialog(false)
    setSkipped(new Set())
    setDone(interpolate(plural(chosen.length, text.done), { time: hourOf(new Date()) }))
    setVersion((value) => value + 1)
    onApproved()
  }
  return (
    <div className="off-batch">
      {pending.length >= 2 ? (
        <>
          <span className="off-batch-text e-num">{plural(pending.length, text.waiting)}</span>
          <Button size="sm" onClick={() => setDialog(true)}>
            {text.open}
          </Button>
        </>
      ) : null}
      {done ? (
        <p className="off-batch-done e-fresh" role="status">
          {done}
        </p>
      ) : null}
      <AlertDialog
        open={dialog}
        onOpenChange={(next) => {
          setDialog(next)
          if (!next) setError(null)
        }}
        title={plural(chosen.length, text.title)}
        text={text.text}
        confirmLabel={plural(chosen.length, text.confirm)}
        cancelLabel={text.cancel}
        busy={busy}
        error={error}
        onConfirm={() => {
          void confirm()
        }}
      >
        <ul className="off-batch-list">
          {pending.map((item) => {
            const key = approvalKey(item)
            const detail = approvalDetail(item, open.data.facts[item.requestId])
            return (
              <li key={key}>
                <Checkbox
                  checked={!skipped.has(key)}
                  onChange={(on) => {
                    setError(null)
                    setSkipped((current) => {
                      const next = new Set(current)
                      if (on) next.delete(key)
                      else next.add(key)
                      return next
                    })
                  }}
                >
                  <span className="off-batch-item">
                    <span className="off-batch-name">{item.name}</span>
                    <span className="off-batch-detail" title={detail.full ?? undefined}>
                      {detail.line}
                    </span>
                  </span>
                </Checkbox>
              </li>
            )
          })}
        </ul>
      </AlertDialog>
    </div>
  )
}
