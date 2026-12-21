import type { Company } from './journey.js'

export const EXPERIENCE_DAYS = 45
export const EQUIPMENT_TO_CONFIRM = 'a definir pelo DP'

export type CompanyRegistration = {
  legalName: string
  cnpj: string
  street: string
  zipCode: string
  city: string
  state: string
}

export type Witness = { name: string }

export type ContractFacts = {
  personName: string
  cpf: string
  address: string
  salaryCents: number
  position: string
  scope: string
  startDate: string
  today: string
  equipment: string
  leaderName: string
  company: CompanyRegistration | null
  witnesses: Witness[]
}

export type ContractVariables = Record<string, string | number>

export const signingCompany = (kind: 'clt' | 'pj', company: Company): Company =>
  kind === 'pj' ? 'Leitura' : company

const digits = (value: string) => value.replace(/\D/g, '')

export function salaryCents(text: string): number | null {
  const cleaned = text.replace(/[^\d.,]/g, '')
  if (!/\d/.test(cleaned)) return null
  let normalized: string
  if (cleaned.includes(',')) normalized = cleaned.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) normalized = cleaned.replace(/\./g, '')
  else normalized = cleaned
  const value = Number(normalized)
  if (!Number.isFinite(value) || value <= 0) return null
  return Math.round(value * 100)
}

const units = [
  'zero',
  'um',
  'dois',
  'três',
  'quatro',
  'cinco',
  'seis',
  'sete',
  'oito',
  'nove',
  'dez',
  'onze',
  'doze',
  'treze',
  'catorze',
  'quinze',
  'dezesseis',
  'dezessete',
  'dezoito',
  'dezenove',
]
const tens = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa']
const hundreds = [
  '',
  'cento',
  'duzentos',
  'trezentos',
  'quatrocentos',
  'quinhentos',
  'seiscentos',
  'setecentos',
  'oitocentos',
  'novecentos',
]

function belowThousand(value: number): string {
  if (value === 100) return 'cem'
  const parts: string[] = []
  const hundred = Math.floor(value / 100)
  const rest = value % 100
  if (hundred > 0) parts.push(hundreds[hundred] as string)
  if (rest > 0 && rest < 20) parts.push(units[rest] as string)
  else if (rest >= 20) {
    const ten = tens[Math.floor(rest / 10)] as string
    parts.push(rest % 10 > 0 ? `${ten} e ${units[rest % 10]}` : ten)
  }
  return parts.join(' e ')
}

export function numberInWords(value: number): string {
  if (!Number.isInteger(value) || value < 0) throw new Error('only whole non-negative numbers')
  if (value === 0) return 'zero'
  const groups: { amount: number; scale: number }[] = []
  let rest = value
  for (let scale = 0; rest > 0; scale++) {
    groups.unshift({ amount: rest % 1000, scale })
    rest = Math.floor(rest / 1000)
  }
  const named = groups
    .filter((group) => group.amount > 0)
    .map((group) => {
      if (group.scale === 0) return { group, text: belowThousand(group.amount) }
      if (group.scale === 1)
        return { group, text: group.amount === 1 ? 'mil' : `${belowThousand(group.amount)} mil` }
      const [single, plural] = group.scale === 2 ? ['milhão', 'milhões'] : ['bilhão', 'bilhões']
      return { group, text: `${belowThousand(group.amount)} ${group.amount === 1 ? single : plural}` }
    })
  return named
    .map((item, index) => {
      if (index === 0) return item.text
      const last = index === named.length - 1
      const joins = last && (item.group.amount < 100 || item.group.amount % 100 === 0)
      return `${joins ? ' e ' : last ? ' ' : ', '}${item.text}`
    })
    .join('')
}

export function moneyInWords(cents: number): string {
  const reais = Math.floor(cents / 100)
  const centavos = cents % 100
  const parts: string[] = []
  if (reais > 0) {
    const words = numberInWords(reais)
    const exactMillions = reais >= 1_000_000 && reais % 1_000_000 === 0
    parts.push(`${words}${exactMillions ? ' de' : ''} ${reais === 1 ? 'real' : 'reais'}`)
  }
  if (centavos > 0) parts.push(`${numberInWords(centavos)} ${centavos === 1 ? 'centavo' : 'centavos'}`)
  return parts.length > 0 ? parts.join(' e ') : 'zero reais'
}

export function addDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T12:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function formatZipCode(value: string): string | null {
  const zip = digits(value)
  return zip.length === 8 ? `${zip.slice(0, 5)}-${zip.slice(5)}` : null
}

export function formatAddress(input: {
  street: string
  zipCode: string | null
  city: string | null
  state: string | null
}): string | null {
  const street = input.street.trim().replace(/[\s,]+$/, '')
  if (street.length < 5) return null
  const city = input.city?.trim()
  const state = input.state?.trim().toUpperCase()
  const place = city ? (state ? `${city}/${state}` : city) : null
  const zip = input.zipCode ? formatZipCode(input.zipCode) : null
  return [street, place, zip ? `CEP ${zip}` : null].filter(Boolean).join(', ')
}

export function splitAddress(address: string): { street: string; zipCode: string } | null {
  const match = /(?:CEP:?\s*)?(\d{5})-?(\d{3})\b/i.exec(address)
  if (!match) return null
  const street = `${address.slice(0, match.index)}${address.slice(match.index + match[0].length)}`
    .replace(/\s*,\s*,/g, ',')
    .replace(/^[\s,]+|[\s,]+$/g, '')
  if (street.length < 5) return null
  return { street, zipCode: `${match[1]}-${match[2]}` }
}

export function validCnpj(value: string): string | null {
  const cnpj = digits(value)
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) return null
  const check = (length: number) => {
    const weights =
      length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const sum = weights.reduce((total, weight, index) => total + weight * Number(cnpj[index]), 0)
    const rest = sum % 11
    return rest < 2 ? 0 : 11 - rest
  }
  return check(12) === Number(cnpj[12]) && check(13) === Number(cnpj[13]) ? cnpj : null
}

export function missingForContract(kind: 'clt' | 'pj', facts: Partial<ContractFacts>): string[] {
  const missing: string[] = []
  if (!facts.cpf) missing.push('o CPF')
  if (kind === 'clt' && !(facts.address && splitAddress(facts.address))) missing.push('o endereço com CEP')
  if (kind === 'pj' && !facts.company) missing.push('os dados do Cartão CNPJ')
  if (!facts.salaryCents) missing.push(kind === 'pj' ? 'o valor mensal no cadastro' : 'o salário no cadastro')
  if (!facts.startDate) missing.push('a data de início')
  if (kind === 'pj' && (facts.witnesses?.length ?? 0) < 2) missing.push('as duas testemunhas')
  return missing
}

export function contractVariables(kind: 'clt' | 'pj', facts: ContractFacts): ContractVariables {
  if (kind === 'clt') {
    const address = splitAddress(facts.address)
    if (!address) throw new Error('the address has no CEP')
    return {
      employee_name: facts.personName,
      employee_address: address.street,
      employee_zip_code: address.zipCode,
      employee_cpf: digits(facts.cpf),
      position: facts.position,
      salary: facts.salaryCents,
      salary_in_words: moneyInWords(facts.salaryCents),
      start_date: facts.startDate,
      end_date: addDays(facts.startDate, EXPERIENCE_DAYS - 1),
      equipment: facts.equipment,
      contract_date: facts.today,
    }
  }
  const company = facts.company
  if (!company) throw new Error('the CNPJ card was not read')
  const [first, second] = facts.witnesses
  if (!first || !second) throw new Error('two witnesses are needed')
  return {
    contractor_name: company.legalName,
    contractor_cnpj: digits(company.cnpj),
    contractor_address: company.street,
    contractor_zip_code: company.zipCode,
    contractor_city: `${company.city}/${company.state}`,
    representative_name: facts.personName,
    representative_cpf: digits(facts.cpf),
    service_scope: facts.scope,
    fee: facts.salaryCents,
    fee_in_words: moneyInWords(facts.salaryCents),
    focal_point: facts.leaderName,
    contract_date: facts.today,
    first_witness_name: first.name,
    second_witness_name: second.name,
  }
}
