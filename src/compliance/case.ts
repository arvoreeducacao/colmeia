import { envelopeRows } from '../listening/e2e-store.js'
import type { ComplianceStore } from './store.js'
import { type ComplianceEvidence, type ComplianceVault, caseSubject, findingsSubject } from './vault.js'

export type ComplianceCases = {
  vault: ComplianceVault
  store: Pick<ComplianceStore, 'has' | 'record' | 'discard'>
}

export type CaseIndex = (field: string, value: string) => string

export type SealedOutcome = { id: string; endToEnd: boolean; findingsEndToEnd: boolean }

export const caseKey = (index: CaseIndex, source: string, externalId: string) =>
  index('compliance_case', `${source}:${externalId}`)

export async function sealCaseOnce(
  cases: ComplianceCases,
  index: CaseIndex,
  evidence: ComplianceEvidence,
): Promise<SealedOutcome | null> {
  const dedupeKey = caseKey(index, evidence.source, evidence.externalId)
  if (await cases.store.has(dedupeKey)) return null
  const sealed = await cases.vault.seal(evidence)
  if (!sealed) return null
  const endToEnd = sealed.endToEnd
  await cases.store.record(
    {
      id: sealed.id,
      dedupeKey,
      openedOn: evidence.heldOn,
      objectKey: sealed.objectKey,
      source: evidence.source,
      ciphertext: endToEnd?.ciphertext ?? null,
      findingsCiphertext: endToEnd?.findingsCiphertext ?? null,
      participantsIndex: endToEnd?.participantsIndex ?? [],
    },
    endToEnd
      ? [
          ...envelopeRows(caseSubject(sealed.id), endToEnd.envelopes),
          ...envelopeRows(findingsSubject(sealed.id), endToEnd.findingsEnvelopes),
        ]
      : [],
  )
  return {
    id: sealed.id,
    endToEnd: Boolean(endToEnd),
    findingsEndToEnd: Boolean(endToEnd?.findingsCiphertext),
  }
}

export async function replaceCase(
  cases: ComplianceCases,
  index: CaseIndex,
  evidence: ComplianceEvidence,
): Promise<SealedOutcome | null> {
  await cases.store.discard(caseKey(index, evidence.source, evidence.externalId))
  return sealCaseOnce(cases, index, evidence)
}
