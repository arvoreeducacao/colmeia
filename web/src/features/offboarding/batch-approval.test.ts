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
      request({ id: 'a', status: 'awaiting_plan_approval', canDecidePlan: true }),
      request({ id: 'b', status: 'awaiting_plan_approval', canDecidePlan: false }),
      request({ id: 'c', title: 'Desligamento · Caio Reis', steps: [exitStep()] }),
      request({ id: 'd', steps: [exitStep({ canDecide: false })] }),
      request({ id: 'e', steps: [exitStep({ definition: { action: 'request_revoke' } })] }),
      request({ id: 'f', kind: 'admission', status: 'awaiting_plan_approval', canDecidePlan: true }),
    ])
    expect(pending).toEqual([
      { kind: 'plan', requestId: 'a', name: 'Bia Lemos' },
      { kind: 'exit', requestId: 'c', stepKey: 'exit', name: 'Caio Reis', lastDay: '2027-01-30' },
    ])
    expect(pending.map(approvalKey)).toEqual(['a:plan', 'c:exit'])
    expect(approvalDetail(pending[0] as never)).toBe('Plano dos passos')
    expect(approvalDetail(pending[1] as never)).toContain('Tipo, motivo e último dia em')
  })

  it('approves the plan or the step through the flow routes', async () => {
    const fetcher = vi.fn(async () => new Response('{}', { status: 200 }))
    await approve({ kind: 'plan', requestId: 'a', name: 'Bia' }, fetcher as unknown as typeof fetch)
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
