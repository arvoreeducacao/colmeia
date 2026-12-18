import type { GupyClient } from './client.js'
import { toApplicationRecord, toJobRecord } from './model.js'
import type { GupyStore } from './store.js'

export type ImportCounts = { jobs: number; applications: number; failedJobs: number; lastJobId?: number }

export type ImportOutcome = ImportCounts & { status: 'completed' | 'partial' }

export type ImporterDeps = {
  client: GupyClient
  store: Pick<GupyStore, 'upsertJobs' | 'upsertApplications'>
  onProgress?: (counts: ImportCounts) => Promise<void>
  resumeAfterJobId?: number | null
  log?: (message: string) => void
}

export async function runImport(deps: ImporterDeps): Promise<ImportOutcome> {
  const log = deps.log ?? ((message: string) => console.log(message))
  const counts: ImportCounts = { jobs: 0, applications: 0, failedJobs: 0 }
  const jobIds: number[] = []
  let totalPages = 1
  for (let page = 1; page <= totalPages; page++) {
    const result = await deps.client.listJobs(page)
    totalPages = result.totalPages
    if (!result.results.length) break
    await deps.store.upsertJobs(result.results.map(toJobRecord))
    for (const job of result.results) jobIds.push(job.id)
    counts.jobs += result.results.length
  }
  await deps.onProgress?.(counts)
  const resumeAfter = deps.resumeAfterJobId ?? null
  const pending = [...jobIds]
    .sort((a, b) => a - b)
    .filter((jobId) => resumeAfter === null || jobId > resumeAfter)
  for (const jobId of pending) {
    try {
      let jobPages = 1
      for (let page = 1; page <= jobPages; page++) {
        const result = await deps.client.listApplications(jobId, page)
        jobPages = result.totalPages
        if (!result.results.length) break
        await deps.store.upsertApplications(result.results.map((item) => toApplicationRecord(jobId, item)))
        counts.applications += result.results.length
      }
    } catch (error) {
      counts.failedJobs++
      log(`gupy import: job ${jobId} failed: ${error instanceof Error ? error.message : 'unknown error'}`)
    }
    counts.lastJobId = jobId
    await deps.onProgress?.(counts)
  }
  const { lastJobId: _lastJobId, ...totals } = counts
  return { ...totals, status: counts.failedJobs ? 'partial' : 'completed' }
}
