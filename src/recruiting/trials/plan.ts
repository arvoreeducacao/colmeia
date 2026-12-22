import { z } from 'zod'
import type { Pool } from '../../db/pool.js'
import { RecruitingError } from '../context.js'
import type { TrialStore } from './store.js'

export const MAX_STEPS = 3
export const INVITE_DAYS = 7

export const callPlanSchema = z.object({
  scenarioIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_STEPS)
    .refine((ids) => new Set(ids).size === ids.length),
  exerciseId: z.uuid().nullable(),
  pitch: z
    .string()
    .trim()
    .max(1500)
    .nullable()
    .transform((value) => value || null),
  inviteDays: z.number().int().min(1).max(30),
})
export type CallPlan = z.infer<typeof callPlanSchema>
export type OpeningCallPlan = { openingId: string; title: string; plan: CallPlan | null }

type PlanRow = {
  scenario_ids: string[]
  exercise_id: string | null
  pitch: string | null
  invite_days: number
}

const planOf = (row: PlanRow): CallPlan => ({
  scenarioIds: row.scenario_ids,
  exerciseId: row.exercise_id,
  pitch: row.pitch,
  inviteDays: row.invite_days,
})

export class CallPlans {
  constructor(
    private readonly pool: Pool,
    private readonly trials: TrialStore,
  ) {}

  async get(openingId: string): Promise<CallPlan | null> {
    const { rows } = await this.pool.query<PlanRow>(
      'SELECT scenario_ids, exercise_id, pitch, invite_days FROM recruiting_call_plans WHERE opening_id = $1',
      [openingId],
    )
    return rows[0] ? planOf(rows[0]) : null
  }

  async list(): Promise<OpeningCallPlan[]> {
    const { rows } = await this.pool.query<{ id: string; title: string } & Partial<PlanRow>>(
      `SELECT o.id, o.title, p.scenario_ids, p.exercise_id, p.pitch, p.invite_days
       FROM recruiting_openings o LEFT JOIN recruiting_call_plans p ON p.opening_id = o.id
       WHERE o.status = 'open' AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(o.stages) s WHERE s->>'trial' = 'sales_call'
       )
       ORDER BY o.created_at DESC, o.id`,
    )
    return rows.map((row) => ({
      openingId: row.id,
      title: row.title,
      plan: row.scenario_ids ? planOf(row as PlanRow) : null,
    }))
  }

  async save(openingId: string, plan: CallPlan, by: string): Promise<CallPlan> {
    if (!(await this.list()).some((opening) => opening.openingId === openingId))
      throw new RecruitingError('not_found', 'no open opening with a simulated call')
    const [scenarios, exercises] = await Promise.all([
      this.trials.listScenarios(),
      this.trials.listExercises(),
    ])
    if (
      plan.scenarioIds.some((id) => !scenarios.some((scenario) => scenario.id === id)) ||
      (plan.exerciseId && !exercises.some((exercise) => exercise.id === plan.exerciseId))
    )
      throw new RecruitingError('invalid_input', 'the plan uses something that was removed')
    await this.pool.query(
      `INSERT INTO recruiting_call_plans (opening_id, scenario_ids, exercise_id, pitch, invite_days, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (opening_id) DO UPDATE SET scenario_ids = EXCLUDED.scenario_ids,
         exercise_id = EXCLUDED.exercise_id, pitch = EXCLUDED.pitch, invite_days = EXCLUDED.invite_days,
         updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [openingId, JSON.stringify(plan.scenarioIds), plan.exerciseId, plan.pitch, plan.inviteDays, by],
    )
    return plan
  }
}
