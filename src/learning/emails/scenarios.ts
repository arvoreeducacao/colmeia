export type ScenarioClue = { where: string; text: string }

export type ScenarioCategory = 'billing' | 'document' | 'account' | 'delivery' | 'meeting'

export type ScenarioParams = {
  firstName: string
  ref: string
  amount: string
  tracking: string
  meetingTime: string
}

export type Scenario = {
  key: string
  label: string
  category: ScenarioCategory
  difficulty: 1 | 2 | 3
  brandName: string
  localPart: string
  domainLabel: string
  retrainLessonId: string
  ctaLabel: string
  subjects: string[]
  clues: ScenarioClue[]
  build: (params: ScenarioParams) => string[]
}

export const scenarios: Scenario[] = [
  {
    key: 'billing-overdue',
    label: 'Boleto em aberto',
    category: 'billing',
    difficulty: 1,
    brandName: 'Financeiro',
    localPart: 'financeiro',
    domainLabel: 'pagamentos',
    retrainLessonId: 'email-attachment',
    ctaLabel: 'Ver boleto',
    subjects: [
      'Boleto vencido: regularize hoje',
      'Pagamento pendente no seu nome',
      'Evite o bloqueio: boleto em aberto',
    ],
    clues: [
      { where: 'Endereço de quem enviou', text: 'O domínio não é o oficial da sua empresa, só parece.' },
      { where: 'Prazo apertado', text: 'Dá poucas horas para você agir sem pensar.' },
      {
        where: 'Botão do boleto',
        text: 'Boleto de verdade vem em PDF de quem você conhece, não por um botão.',
      },
    ],
    build: (p) => [
      'Identificamos um boleto em aberto no seu nome.',
      `Referência ${p.ref}, no valor de ${p.amount}.`,
      'Para evitar o bloqueio do seu acesso, regularize até as 18h de hoje.',
      'Abra o boleto pelo botão abaixo e finalize o pagamento.',
    ],
  },
  {
    key: 'document-to-sign',
    label: 'Documento para assinar',
    category: 'document',
    difficulty: 1,
    brandName: 'AssinaDoc',
    localPart: 'no-reply',
    domainLabel: 'assinaturas',
    retrainLessonId: 'email-link',
    ctaLabel: 'Revisar e assinar',
    subjects: [
      'Você recebeu um documento para assinar',
      'Documento aguardando sua assinatura',
      'Assinatura pendente: ação necessária',
    ],
    clues: [
      {
        where: 'Endereço de quem enviou',
        text: 'O remetente usa um domínio parecido, mas não é o serviço real.',
      },
      { where: 'Urgência', text: 'O e-mail diz que o link expira hoje para você clicar rápido.' },
      { where: 'Botão de ação', text: 'O botão abre uma página de login fora do serviço oficial.' },
    ],
    build: (p) => [
      'Um documento importante foi compartilhado com você e aguarda a sua assinatura.',
      `Protocolo ${p.ref}.`,
      'O prazo para assinar termina hoje. Depois disso, o link expira.',
      'Clique no botão abaixo para revisar e assinar agora.',
    ],
  },
  {
    key: 'account-password-expiring',
    label: 'Senha expirando',
    category: 'account',
    difficulty: 2,
    brandName: 'Central de Contas',
    localPart: 'suporte',
    domainLabel: 'conta',
    retrainLessonId: 'account-password',
    ctaLabel: 'Manter minha senha',
    subjects: [
      'Sua senha expira em 24 horas',
      'Ação necessária: renove sua senha',
      'Aviso de segurança: senha prestes a expirar',
    ],
    clues: [
      { where: 'Endereço de quem enviou', text: 'O domínio imita o da empresa, mas tem uma palavra a mais.' },
      { where: 'Pedido de login', text: 'Serviços reais não pedem para você digitar a senha por e-mail.' },
      { where: 'Urgência', text: 'O prazo curto serve para apressar você.' },
    ],
    build: (p) => [
      'Detectamos que a sua senha vai expirar em 24 horas.',
      `Solicitação ${p.ref}.`,
      'Para manter o seu acesso, confirme a sua senha atual pelo botão abaixo.',
      'Se não confirmar, a sua conta será bloqueada por segurança.',
    ],
  },
  {
    key: 'delivery-pending',
    label: 'Entrega retida',
    category: 'delivery',
    difficulty: 2,
    brandName: 'Entregas',
    localPart: 'rastreio',
    domainLabel: 'entregas',
    retrainLessonId: 'email-urgency',
    ctaLabel: 'Liberar entrega',
    subjects: [
      'Sua encomenda está retida',
      'Pendência na entrega do seu pacote',
      'Pacote aguardando: confirme os dados',
    ],
    clues: [
      { where: 'Endereço de quem enviou', text: 'O domínio não é o da transportadora real.' },
      { where: 'Taxa inesperada', text: 'Cobrar uma taxa pequena para liberar a entrega é tática comum.' },
      { where: 'Link de rastreio', text: 'O link leva a uma página que pede os seus dados.' },
    ],
    build: (p) => [
      'A sua encomenda está retida por falta de confirmação.',
      `Código de rastreio ${p.tracking}.`,
      `Há uma taxa de ${p.amount} pendente para liberar a entrega.`,
      'Confirme os seus dados pelo botão abaixo para receber hoje.',
    ],
  },
  {
    key: 'meeting-invite',
    label: 'Convite de reunião falso',
    category: 'meeting',
    difficulty: 3,
    brandName: 'Agenda',
    localPart: 'convites',
    domainLabel: 'reuniao',
    retrainLessonId: 'email-sender',
    ctaLabel: 'Entrar na reunião',
    subjects: [
      'Convite: reunião de alinhamento',
      'Reunião confirmada para hoje',
      'Você foi convidado para uma reunião',
    ],
    clues: [
      { where: 'Endereço de quem enviou', text: 'Parece um convite de agenda, mas o domínio é falso.' },
      { where: 'Link da reunião', text: 'O link de entrada pede login antes de abrir a chamada.' },
      { where: 'Contexto vago', text: 'O convite não diz quem organizou nem qual é a pauta.' },
    ],
    build: (p) => [
      'Você foi adicionado a uma reunião de alinhamento.',
      `Começa às ${p.meetingTime}, sala ${p.ref}.`,
      'Entre pelo botão abaixo para confirmar a sua presença.',
      'O acesso exige confirmar o seu login antes de abrir a chamada.',
    ],
  },
]

const forbiddenWords = [
  'salário',
  'salario',
  'holerite',
  'contracheque',
  'demissão',
  'demissao',
  'desligamento',
  'rescisão',
  'rescisao',
  'plano de saúde',
  'plano de saude',
  'atestado',
  'bônus',
  'bonus',
  'participação nos lucros',
  'seu filho',
  'sua filha',
  'emergência familiar',
]

export function contentViolation(text: string): string | null {
  const haystack = text.toLowerCase()
  return forbiddenWords.find((word) => haystack.includes(word)) ?? null
}

export function scenarioByKey(key: string): Scenario | undefined {
  return scenarios.find((scenario) => scenario.key === key)
}

export function lookalikeDomain(scenario: Scenario, orgDomain: string): string {
  const base = (orgDomain.split('.')[0] ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'org'
  return `${base}-${scenario.domainLabel}.net`
}

export function fromAddress(scenario: Scenario, orgDomain: string): string {
  return `${scenario.localPart}@${lookalikeDomain(scenario, orgDomain)}`
}

function hashSeed(seed: string): number {
  let h = 1779033703 ^ seed.length
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353)
    h = (h << 13) | (h >>> 19)
  }
  return h >>> 0
}

export function seededRandom(seed: string): () => number {
  let a = hashSeed(seed)
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick<T>(random: () => number, items: readonly T[]): T {
  const item = items[Math.floor(random() * items.length) % items.length]
  if (item === undefined) throw new Error('cannot pick from an empty list')
  return item
}

function buildParams(random: () => number, firstName: string): ScenarioParams {
  const ref = 100000 + Math.floor(random() * 899999)
  const cents = Math.floor(random() * 90) + 10
  const reais = Math.floor(random() * 400) + 20
  const hour = 9 + Math.floor(random() * 8)
  return {
    firstName,
    ref: `#${ref}`,
    amount: `R$ ${reais},${cents}`,
    tracking: `BR${Math.floor(random() * 900000000) + 100000000}XY`,
    meetingTime: `${String(hour).padStart(2, '0')}:${pick(random, ['00', '15', '30', '45'])}`,
  }
}

export type RenderedEmail = {
  scenarioKey: string
  subject: string
  fromName: string
  fromAddress: string
  text: string
  html: string
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function renderScenario(
  scenario: Scenario,
  options: { personName: string; orgDomain: string; link: string; seed: string },
): RenderedEmail {
  const random = seededRandom(`${scenario.key}:${options.seed}`)
  const firstName = options.personName.trim().split(/\s+/)[0] ?? ''
  const params = buildParams(random, firstName)
  const subject = pick(random, scenario.subjects)
  const lines = [firstName ? `Olá, ${firstName},` : 'Olá,', ...scenario.build(params)]
  const text = `${lines.join('\n\n')}\n\n${scenario.ctaLabel}: ${options.link}`
  const paragraphs = lines
    .map((line) => `<p style="margin:0 0 14px;line-height:1.5">${escapeHtml(line)}</p>`)
    .join('')
  const html = `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:560px;margin:0 auto;padding:24px"><p style="font-weight:700;font-size:18px;margin:0 0 18px">${escapeHtml(scenario.brandName)}</p>${paragraphs}<p style="margin:22px 0"><a href="${escapeHtml(options.link)}" style="background:#2b6cb0;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block;font-weight:700">${escapeHtml(scenario.ctaLabel)}</a></p></body></html>`
  return {
    scenarioKey: scenario.key,
    subject,
    fromName: scenario.brandName,
    fromAddress: fromAddress(scenario, options.orgDomain),
    text,
    html,
  }
}
