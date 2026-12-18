import type { EvidenceFinding } from '../compliance/vault.js'
import type { ConductFinding } from './judge.js'
import type { FindingKind, NewConductFinding } from './store.js'

export const CONDUCT_FINDING_FIELD = 'conduct_finding'

export type SpeakerDirectory = ReadonlyMap<string, string>

export function evidenceFindings(
  findings: readonly ConductFinding[],
  speakers: SpeakerDirectory,
): EvidenceFinding[] {
  return findings.map((finding) => {
    const speakerId = speakers.get(finding.speaker)
    return { ...finding, ...(speakerId ? { speakerId } : {}) }
  })
}

export function findingRows(input: {
  findings: readonly ConductFinding[]
  speakers: SpeakerDirectory
  index: (field: string, value: string) => string
  source: string
  externalId: string
  caseId: string
  kind: FindingKind
  heldAt: string
  link: string | null
}): NewConductFinding[] {
  const firstAt = new Map<string, number>()
  for (const finding of input.findings) {
    const personId = input.speakers.get(finding.speaker)
    if (!personId) continue
    const known = firstAt.get(personId)
    if (known === undefined || finding.at < known) firstAt.set(personId, finding.at)
  }
  return [...firstAt].map(([speakerPersonId, at]) => ({
    dedupeKey: input.index(CONDUCT_FINDING_FIELD, `${input.source}:${input.externalId}:${speakerPersonId}`),
    caseId: input.caseId,
    speakerPersonId,
    kind: input.kind,
    heldAt: input.heldAt,
    atSecond: input.kind === 'meeting' ? at : null,
    link: input.link,
  }))
}
