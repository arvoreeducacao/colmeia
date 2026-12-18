import type { ComplianceStore } from './store.js'
import type { ComplianceEvidence, ComplianceVault } from './vault.js'

export type ComplianceCases = { vault: ComplianceVault; store: Pick<ComplianceStore, 'has' | 'record'> }

export type CaseIndex = (field: string, value: string) => string

export async function sealCaseOnce(
  cases: ComplianceCases,
  index: CaseIndex,
  evidence: ComplianceEvidence,
): Promise<boolean> {
  const dedupeKey = index('compliance_case', `${evidence.source}:${evidence.externalId}`)
  if (await cases.store.has(dedupeKey)) return false
  const sealed = await cases.vault.seal(evidence)
  if (!sealed) return false
  await cases.store.record({
    id: sealed.id,
    dedupeKey,
    openedOn: evidence.heldOn,
    objectKey: sealed.objectKey,
  })
  return true
}
