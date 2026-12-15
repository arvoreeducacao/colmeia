import { z } from 'zod'

export const stepOwners = ['agent', 'people_team', 'leader'] as const
export const stepOwnerSchema = z.enum(stepOwners)
export type StepOwner = z.infer<typeof stepOwnerSchema>

const keySchema = z.string().regex(/^[a-z][a-z0-9_]*$/)

export const trialKinds = ['sales_call', 'coding'] as const
export const trialKindSchema = z.enum(trialKinds)
export type TrialKind = z.infer<typeof trialKindSchema>

export const stageSchema = z.object({
  key: keySchema,
  name: z.string().min(1),
  owner: stepOwnerSchema,
  passRule: z.string().min(1).nullable(),
  minScore: z.number().min(0).max(10).nullable(),
  schedulesInterview: z.boolean(),
  trial: trialKindSchema.nullable().optional(),
})
export type Stage = z.infer<typeof stageSchema>

export const approvalPointSchema = z.object({
  key: keySchema,
  name: z.string().min(1),
  approver: stepOwnerSchema.exclude(['agent']),
})
export type ApprovalPoint = z.infer<typeof approvalPointSchema>

export const flowTemplateSchema = z
  .object({
    key: keySchema,
    version: z.number().int().positive(),
    name: z.string().min(1),
    approvalPoints: z.array(approvalPointSchema),
    stages: z.array(stageSchema).min(1),
  })
  .refine((template) => new Set(template.stages.map((stage) => stage.key)).size === template.stages.length, {
    message: 'stage keys must be unique',
  })
export type FlowTemplate = z.infer<typeof flowTemplateSchema>
