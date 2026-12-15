export const verdicts = ['safe', 'suspicious', 'likely_scam'] as const
export type Verdict = (typeof verdicts)[number]

export const signalKinds = ['lookalike', 'credential', 'payment', 'attachment', 'urgency', 'link'] as const
export type SignalKind = (typeof signalKinds)[number]

export type TextAnalysis = {
  domains: string[]
  urls: string[]
  urgency: boolean
  credentialRequest: boolean
  lookalike: boolean
  payment: boolean
  attachment: boolean
  compromised: boolean
  signals: SignalKind[]
}

const urgencyWords = [
  'urgente',
  'imediat',
  'agora',
  'hoje',
  'expira',
  'bloqueio',
  'bloquear',
  'último',
  'ultimo',
  'prazo',
  '24 horas',
  '24h',
  'última chance',
  'ultima chance',
]
const credentialWords = [
  'senha',
  'login',
  'dados bancários',
  'dados bancarios',
  'cartão',
  'cartao',
  'cpf',
  'código de acesso',
  'codigo de acesso',
  'credencial',
]
const paymentWords = [
  'pix',
  'boleto',
  'pagamento',
  'pagar',
  'transferência',
  'transferencia',
  'fatura',
  'cobrança',
  'cobranca',
]
const attachmentWords = ['.html', '.htm', '.exe', '.scr', '.zip', '.js', 'executável', 'executavel', 'anexo']
const compromisedWords = [
  'digitei a senha',
  'digitei minha senha',
  'coloquei a senha',
  'coloquei minha senha',
  'informei a senha',
  'preenchi a senha',
  'dei minha senha',
  'passei a senha',
  'entrei com a senha',
  'cai no golpe',
  'caí no golpe',
  'cai num golpe',
  'caí num golpe',
  'coloquei meus dados',
  'informei meus dados',
]

const has = (lower: string, words: readonly string[]) => words.some((word) => lower.includes(word))

function domainsIn(text: string, urls: readonly string[]): string[] {
  const found = new Set<string>()
  for (const url of urls) {
    try {
      found.add(new URL(url).hostname.toLowerCase())
    } catch {}
  }
  for (const match of text.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) ?? []) found.add(match.toLowerCase())
  return [...found]
}

export function analyzeText(text: string, orgDomain: string): TextAnalysis {
  const lower = text.toLowerCase()
  const urls = text.match(/https?:\/\/[^\s)<>"']+/gi) ?? []
  const domains = domainsIn(text, urls)
  const org = orgDomain.toLowerCase()
  const base = org.split('.')[0] ?? org
  const lookalike = domains.some(
    (domain) => base.length > 0 && domain.includes(base) && domain !== org && !domain.endsWith(`.${org}`),
  )
  const analysis = {
    domains,
    urls,
    lookalike,
    credentialRequest: has(lower, credentialWords),
    payment: has(lower, paymentWords),
    attachment: has(lower, attachmentWords),
    urgency: has(lower, urgencyWords),
    compromised: has(lower, compromisedWords),
  }
  const signals: SignalKind[] = []
  if (analysis.lookalike) signals.push('lookalike')
  if (analysis.credentialRequest) signals.push('credential')
  if (analysis.payment) signals.push('payment')
  if (analysis.attachment) signals.push('attachment')
  if (analysis.urgency) signals.push('urgency')
  if (urls.length > 0) signals.push('link')
  return { ...analysis, signals }
}

export function classify(analysis: TextAnalysis): Verdict {
  if (analysis.compromised) return 'likely_scam'
  const strong = [
    analysis.lookalike,
    analysis.credentialRequest,
    analysis.payment,
    analysis.attachment,
  ].filter(Boolean).length
  const hasLink = analysis.urls.length > 0
  if (strong >= 2 || (analysis.credentialRequest && hasLink)) return 'likely_scam'
  if (strong >= 1 || (analysis.urgency && hasLink)) return 'suspicious'
  return 'safe'
}
