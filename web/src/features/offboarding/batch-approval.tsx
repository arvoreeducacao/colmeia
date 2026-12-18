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
import { messages } from './messages.js'

const text = messages.batch

export type PendingApproval =
  | { kind: 'plan'; requestId: string; name: string }
  | { kind: 'exit'; requestId: string; stepKey: string; name: string; lastDay: string | null }

const exitOutput = z.object({ lastDay: z.string() })

export function pendingApprovals(requests: readonly OpenRequest[]): PendingApproval[] {
  const pending: PendingApproval[] = []
  for (const request of requests) {
    if (request.kind !== 'offboarding') continue
    const name = nameInTitle(request.title)
    if (request.status === 'awaiting_plan_approval' && request.canDecidePlan) {
      pending.push({ kind: 'plan', requestId: request.id, name })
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

export function approvalDetail(item: PendingApproval): string {
  if (item.kind === 'plan') return text.plan
  return item.lastDay
    ? interpolate(text.exit, { date: formatCalendarDate(item.lastDay, 'long') })
    : text.exitNoDate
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
    (signal: AbortSignal) => loadOpenRequests(signal).then((data) => ({ ...data, version })),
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
          if (chosen.length > 0) void confirm()
        }}
      >
        <ul className="off-batch-list">
          {pending.map((item) => {
            const key = approvalKey(item)
            return (
              <li key={key}>
                <Checkbox
                  checked={!skipped.has(key)}
                  onChange={(on) =>
                    setSkipped((current) => {
                      const next = new Set(current)
                      if (on) next.delete(key)
                      else next.add(key)
                      return next
                    })
                  }
                >
                  <span className="off-batch-item">
                    <span className="off-batch-name">{item.name}</span>
                    <span className="off-batch-detail">{approvalDetail(item)}</span>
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
