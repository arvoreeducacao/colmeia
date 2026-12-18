import { envelopeRows } from '../listening/e2e-store.js'
import type { ComplianceStore } from './store.js'
import { type ComplianceEvidence, type ComplianceVault, caseSubject } from './vault.js'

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
  await cases.store.record(
    {
      id: sealed.id,
      dedupeKey,
      openedOn: evidence.heldOn,
      objectKey: sealed.objectKey,
      source: evidence.source,
      ciphertext: sealed.endToEnd?.ciphertext ?? null,
      participantsIndex: sealed.endToEnd?.participantsIndex ?? [],
    },
    sealed.endToEnd ? envelopeRows(caseSubject(sealed.id), sealed.endToEnd.envelopes) : [],
  )
  return true
}
