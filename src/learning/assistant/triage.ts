export const verdicts = ['safe', 'suspicious', 'likely_scam'] as const
export type Verdict = (typeof verdicts)[number]

export type Analysis = {
  domains: string[]
  hasLink: boolean
  urgency: boolean
  credentials: boolean
  payment: boolean
  attachment: boolean
  lookalike: boolean
  compromised: boolean
  signals: string[]
}

const urgencyWords = [
  'urgente',
  'imediat',
  'agora',
  'hoje',
  'expira',
  'bloqueio',
  'bloquear',
  'ultimo',
  'ultima chance',
  'prazo',
  '24 horas',
  '24h',
]
const credentialWords = [
  'senha',
  'login',
  'dados bancarios',
  'cartao',
  'cpf',
  'codigo de acesso',
  'codigo de verificacao',
  'credencial',
]
const paymentWords = ['pix', 'boleto', 'pagamento', 'pagar', 'transferencia', 'fatura', 'cobranca']
const attachmentWords = ['.html', '.htm', '.exe', '.scr', '.zip', '.js', 'executavel', 'anexo']
const compromisedWords = [
  'digitei a senha',
  'digitei minha senha',
  'digitei a minha senha',
  'coloquei a senha',
  'coloquei minha senha',
  'coloquei a minha senha',
  'informei a senha',
  'informei minha senha',
  'preenchi a senha',
  'dei minha senha',
  'dei a minha senha',
  'passei a senha',
  'passei minha senha',
  'entrei com a senha',
  'cai no golpe',
  'cai num golpe',
  'cai em um golpe',
  'coloquei meus dados',
  'informei meus dados',
]

const shortQuestion = 60

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

function domainsOf(text: string): string[] {
  const urls = (text.match(/https?:\/\/[^\s)<>"']+/gi) ?? []).flatMap((url) => {
    try {
      return [new URL(url).hostname.toLowerCase()]
    } catch {
      return []
    }
  })
  const bare = (text.match(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi) ?? []).map((item) => item.toLowerCase())
  return [...new Set([...urls, ...bare])]
}

export function analyze(text: string, orgDomain: string): Analysis {
  const words = plain(text)
  const has = (list: readonly string[]) => list.some((word) => words.includes(word))
  const domains = domainsOf(text)
  const label = orgDomain.split('.')[0]?.toLowerCase() ?? ''
  const own = (domain: string) => domain === orgDomain || domain.endsWith(`.${orgDomain}`)
  const lookalike = label.length > 0 && domains.some((domain) => domain.includes(label) && !own(domain))
  const hasLink = /https?:\/\//i.test(text)
  const urgency = has(urgencyWords)
  const credentials = has(credentialWords)
  const payment = has(paymentWords)
  const attachment = has(attachmentWords)
  return {
    domains,
    hasLink,
    urgency,
    credentials,
    payment,
    attachment,
    lookalike,
    compromised: has(compromisedWords),
    signals: [
      ...(lookalike ? ['endereço parecido com o da empresa, mas diferente'] : []),
      ...(credentials ? ['fala em senha, login ou dados pessoais'] : []),
      ...(payment ? ['fala em pagamento ou Pix'] : []),
      ...(attachment ? ['traz anexo ou arquivo'] : []),
      ...(urgency ? ['tem pressa ou ameaça de bloqueio'] : []),
      ...(hasLink ? ['tem link para clicar'] : []),
    ],
  }
}

export function classify(analysis: Analysis): Verdict {
  if (analysis.compromised) return 'likely_scam'
  const strong = [analysis.lookalike, analysis.credentials, analysis.payment, analysis.attachment].filter(
    Boolean,
  ).length
  if (strong >= 2 || (analysis.credentials && analysis.hasLink)) return 'likely_scam'
  if (strong >= 1 || (analysis.urgency && analysis.hasLink)) return 'suspicious'
  return 'safe'
}

export const lacksContent = (text: string, analysis: Analysis) =>
  !analysis.compromised &&
  analysis.signals.length === 0 &&
  analysis.domains.length === 0 &&
  text.trim().length <= shortQuestion

export const askForContent =
  'Cole aqui o texto da mensagem, com o endereço de quem mandou e o link, se tiver. Se foi uma ligação, conte o que a pessoa pediu. Até lá, não clique e não responda.'

export function rulesReply(analysis: Analysis, verdict: Verdict, reportEmail: string | null): string {
  const opening = {
    likely_scam: 'Isso é provável golpe.',
    suspicious: 'Isso é suspeito.',
    safe: 'Não vi sinais claros de golpe, mas confira com cuidado.',
  }[verdict]
  const report = reportEmail
    ? `Encaminhe a mensagem para o time de segurança, em ${reportEmail}, e espere a resposta.`
    : 'Avise o time de segurança pelo canal oficial da empresa e espere a resposta.'
  return [
    analysis.compromised ? 'Sem pânico: dá para agir agora.' : opening,
    ...(analysis.compromised
      ? ['Se você digitou a senha, troque agora, neste serviço e em todos onde ela se repete.']
      : []),
    ...(analysis.credentials && !analysis.compromised
      ? ['Não digite senha nem dados a partir desta mensagem.']
      : []),
    ...(analysis.payment ? ['Não pague nem faça Pix sem confirmar antes.'] : []),
    ...(analysis.attachment ? ['Não abra o anexo.'] : []),
    ...(analysis.lookalike ? ['O endereço parece o da empresa, mas é outro.'] : []),
    ...(analysis.hasLink ? ['Não clique no link.'] : []),
    ...(verdict === 'safe' ? [] : [report]),
    'Na dúvida, confirme por um canal que você já conhece.',
  ].join(' ')
}
