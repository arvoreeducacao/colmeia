const word = (pattern: string) => new RegExp(`(?<!\\p{L})(?:${pattern})(?!\\p{L})`, 'iu')

const forbidden: readonly RegExp[] = [
  word('sa[uú]de|doen[cç]as?|doentes?|cirurgias?|atestados?|m[eé]dic[oa]s?|hospital|interna[cç][aã]o'),
  word('diagn[oó]sticos? (?:de|m[eé]dico)|terapia|terapeuta|psic[oó]log[oa]s?|psiquiatras?|rem[eé]dios?'),
  word('depress[aã]o|depressiv[oa]|ansiedade|burnout|gr[aá]vidas?|gravidez|gestante|gesta[cç][aã]o'),
  word('licen[cç]a(?:-| )(?:maternidade|paternidade|m[eé]dica)|afastamento|cid|sick|illness|pregnan\\p{L}*'),
  word('sal[aá]rios?|salarial|remunera[cç][aã]o|holerite|contracheque|b[oô]nus|plr|r\\$\\s*\\d.*|salary'),
  word('ass[eé]dio|den[uú]ncias?|canal de escuta|ouvidoria|m[aá] conduta|conduta|advert[eê]ncias?'),
  word('medidas? disciplinar(?:es)?|justa causa|discrimina[cç][aã]o|harass\\p{L}*|misconduct'),
  word('g[eê]nero|mulher(?:es)?|homens?|gays?|l[eé]sbicas?|bissexual|transg[eê]ner[oa]|trans|gender'),
  word('c[aâ]ncer|quimioterapia|radioterapia|acamad[oa]s?|cadeirantes?|cadeira de rodas'),
  word(
    'av[oó]s?|av[oô]s?|marido|esposa|g[eê]me[oa]s|m[aã]e|pai|maternidade|paternidade|filh[oa]s?|casad[oa]|solteir[oa]',
  ),
  word('ra[cç]a|racial|negr[oa]s?|pret[oa]s?|pard[oa]s?|branc[oa]s?|ind[ií]genas?|etnia|[eé]tnic[oa]|race'),
  word('defici[eê]ncias?|deficientes?|pcd|autis\\p{L}*|tdah|neurodiverg\\p{L}*|disabilit\\p{L}*'),
  word('idade|\\d+ anos de idade|idos[oa]s?|jovem|jovens|velh[oa]s?|novinh[oa]s?|age'),
  word('religi[aã]o|religios[oa]s?|evang[eé]lic[oa]s?|cat[oó]lic[oa]s?|orienta[cç][aã]o sexual'),
]

export const allowed = (text: string): boolean => !forbidden.some((pattern) => pattern.test(text))

const sentenceEnd = /(?<=[.!?;…])\s+/u

export function withoutForbidden(text: string): string {
  return text
    .split('\n')
    .map((line) => line.split(sentenceEnd).filter(allowed).join(' '))
    .filter((line) => line.trim())
    .join('\n')
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function withoutName(text: string, names: readonly (string | null)[]): string {
  const parts = names
    .flatMap((name) => (name ? [name, ...name.split(/\s+/)] : []))
    .filter((part) => part.length > 2)
    .sort((a, b) => b.length - a.length)
  if (parts.length === 0) return text
  return text.replace(
    new RegExp(`(?<!\\p{L})(?:${parts.map(escaped).join('|')})(?!\\p{L})`, 'gu'),
    '[pessoa]',
  )
}
