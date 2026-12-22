import type { PastDescription } from './types.js'

export type PastRejection = { reason: string; count: number }

export type OpeningHistory = {
  openings(): Promise<{ id: string; title: string }[]>
  descriptions(ids: readonly string[]): Promise<PastDescription[]>
  rejectionReasons(ids: readonly string[]): Promise<PastRejection[]>
}

export type SimilarHistory = { descriptions: PastDescription[]; rejections: PastRejection[] }

const TEXTS = 3
const OPENINGS = 8
const CLOSE_ENOUGH = 0.5
const TEXT_LIMIT = 4000

const genericWords = new Set([
  'para',
  'com',
  'pessoa',
  'vaga',
  'arvore',
  'banco',
  'talentos',
  'remoto',
  'hibrido',
  'presencial',
  'exclusiva',
  'afirmativa',
  'junior',
  'pleno',
  'senior',
  'analista',
  'assistente',
  'auxiliar',
  'especialista',
  'coordenador',
  'coordenadora',
  'coordenacao',
  'gerente',
  'lider',
  'estagio',
  'estagiario',
  'estagiaria',
])

const roleWords = (title: string) => {
  const words = title
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1)
  const specific = words.filter((word) => word.length > 2 && !genericWords.has(word))
  return new Set(specific.length ? specific : words)
}

export function roleSimilarity(a: string, b: string): number {
  const left = roleWords(a)
  const right = roleWords(b)
  let shared = 0
  for (const word of left) if (right.has(word)) shared++
  return shared / Math.max(1, Math.min(left.size, right.size))
}

export async function similarHistory(
  source: OpeningHistory | null | undefined,
  title: string,
  known: readonly { description: PastDescription; score: number }[],
): Promise<SimilarHistory> {
  const matches = ((await source?.openings()) ?? [])
    .map((opening) => ({ id: opening.id, score: roleSimilarity(opening.title, title) }))
    .filter((opening) => opening.score >= CLOSE_ENOUGH)
    .sort((a, b) => b.score - a.score)
    .slice(0, OPENINGS)
  if (!source || !matches.length) {
    return { descriptions: known.slice(0, TEXTS).map((entry) => entry.description), rejections: [] }
  }
  const scores = new Map(matches.map((match) => [match.id, match.score]))
  const texts = await source.descriptions(matches.slice(0, TEXTS).map((match) => match.id))
  const past = texts.map((description) => ({
    description: { ...description, description: description.description.slice(0, TEXT_LIMIT) },
    score: scores.get(description.id) ?? 0,
  }))
  return {
    descriptions: [...known, ...past]
      .sort((a, b) => b.score - a.score)
      .slice(0, TEXTS)
      .map((entry) => entry.description),
    rejections: await source.rejectionReasons(matches.map((match) => match.id)),
  }
}
