import { describe, expect, it, vi } from 'vitest'
import type { OpenRequest } from '../admission/api.js'
import { approvalDetail, approvalKey, approve, pendingApprovals } from './batch-approval.js'

const request = (overrides: Partial<OpenRequest>): OpenRequest => ({
  id: 'r1',
  kind: 'offboarding',
  title: 'Desligamento · Bia Lemos',
  personId: 'p1',
  status: 'running',
  anchorDate: null,
  error: null,
  createdAt: '2027-01-02T12:00:00Z',
  closedAt: null,
  waitingOn: [],
  waitingSteps: [],
  steps: [],
  canDecidePlan: false,
  ...overrides,
})

const exitStep = (overrides: Record<string, unknown> = {}) =>
  ({
    key: 'exit',
    position: 0,
    definition: { action: 'draft_exit' },
    owner: 'agent',
    approval: 'people_team',
    status: 'awaiting_approval',
    dueDate: null,
    note: null,
    output: { lastDay: '2027-01-30' },
    canAct: false,
    canDecide: true,
    ...overrides,
  }) as unknown as OpenRequest['steps'][number]

describe('offboarding batch approval', () => {
  it('lists the plans and exit proposals the viewer can decide, and nothing else', () => {
    const pending = pendingApprovals([
      request({
        id: 'a',
        status: 'awaiting_plan_approval',
        canDecidePlan: true,
        steps: [
          exitStep({ status: 'pending' }),
          exitStep({
            key: 'end',
            definition: { action: 'end_contract' },
            status: 'pending',
            dueDate: '2026-12-20',
          }),
        ],
      }),
      request({ id: 'b', status: 'awaiting_plan_approval', canDecidePlan: false }),
      request({ id: 'c', title: 'Desligamento · Caio Reis', steps: [exitStep()] }),
      request({ id: 'd', steps: [exitStep({ canDecide: false })] }),
      request({ id: 'e', steps: [exitStep({ definition: { action: 'request_revoke' } })] }),
      request({ id: 'f', kind: 'admission', status: 'awaiting_plan_approval', canDecidePlan: true }),
    ])
    expect(pending).toEqual([
      { kind: 'plan', requestId: 'a', name: 'Bia Lemos', steps: 2, accessesEnd: '2026-12-20' },
      { kind: 'exit', requestId: 'c', stepKey: 'exit', name: 'Caio Reis', lastDay: '2027-01-30' },
    ])
    expect(pending.map(approvalKey)).toEqual(['a:plan', 'c:exit'])
    expect(approvalDetail(pending[0] as never).line).toBe(
      'Aprovar o plano · 2 passos, acessos saem em 20 de dez',
    )
    expect(
      approvalDetail(pending[1] as never, { exitType: 'Demissão pela empresa', reason: 'Reestruturação' }),
    ).toEqual({
      line: 'Aprovar tipo, motivo e último dia · sem justa causa · reestruturação · 30 de jan',
      full: null,
    })
    const long = 'Reestruturação do time de aquisição depois da mudança de metas do trimestre'
    const cut = approvalDetail(pending[1] as never, { exitType: 'Pedido de demissão', reason: long })
    expect(cut.full).toBe(long)
    expect(cut.line).toContain('pedido da pessoa · reestruturação do time de aquisição dep… · 30 de jan')
  })

  it('approves the plan or the step through the flow routes', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }))
    await approve(
      { kind: 'plan', requestId: 'a', name: 'Bia', steps: 1, accessesEnd: null },
      fetcher as unknown as typeof fetch,
    )
    await approve(
      { kind: 'exit', requestId: 'c', stepKey: 'exit', name: 'Caio', lastDay: null },
      fetcher as unknown as typeof fetch,
    )
    expect(fetcher.mock.calls.map((call) => (call as unknown as [string])[0])).toEqual([
      '/api/flows/requests/a/plan/approve',
      '/api/flows/requests/c/steps/exit/approve',
    ])
  })
})
