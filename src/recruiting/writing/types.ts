import { z } from 'zod'

export const writingAssessmentInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  case: z.string().trim().min(1).max(4000),
  rubric: z.array(z.string().trim().min(1).max(300)).min(1).max(12),
  timeLimitMinutes: z.number().int().min(5).max(120),
  maxChars: z.number().int().min(100).max(5000),
})
export type WritingAssessmentInput = z.infer<typeof writingAssessmentInputSchema>

export const writingCheckReportSchema = z.object({
  caseHash: z.string().min(1),
  referenceScore: z.number().min(0).max(10),
  weakScore: z.number().min(0).max(10),
  checkedAt: z.string().min(1),
})
export type WritingCheckReport = z.infer<typeof writingCheckReportSchema>

export type WritingAssessmentStatus = 'active' | 'archived'

export type WritingAssessment = WritingAssessmentInput & {
  id: string
  checkReport: WritingCheckReport | null
  status: WritingAssessmentStatus
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

export const WRITING_PASS_MARK = 7
