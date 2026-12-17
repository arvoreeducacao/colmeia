import {
  type Answer,
  type Board,
  type Notice,
  type Policy,
  type PolicySummary,
  publishedVersion,
  type ReadablePolicy,
  readable,
  sectionsOf,
  summarize,
} from '../../../../src/policies/model.js'
import type { Editable, NoticeMove, PolicyDraft, SuggestionMove } from './api.js'

const howWeWork = `A Árvore trabalha em modelo híbrido. O escritório fica aberto de segunda a sexta, das 8h às 20h.

## Dias no escritório

Cada time combina dois dias fixos por semana no escritório. Os outros dias são livres para trabalhar de onde preferir, dentro do Brasil.

## Horário

Não controlamos horário de entrada. Esteja disponível das 10h às 16h para reuniões e avise o seu time quando precisar sair nesse período.

## Equipamento

A empresa empresta notebook, fone e monitor. Peça pelo canal #gente-ajuda e devolva tudo no desligamento.`

const travelV1 = `Viagens a trabalho precisam do ok da liderança antes da compra.

## Passagens

Compre pela agência parceira com pelo menos 14 dias de antecedência. Voos acima de 4 horas podem ser na classe econômica premium.

## Hospedagem

A diária de hotel vai até R$ 380 nas capitais e R$ 300 nas outras cidades.

## Reembolso

Guarde as notas fiscais e peça o reembolso pela Colmeia em até 30 dias depois da volta.`

const travelV2 = `${travelV1}

## Alimentação

A empresa paga até R$ 120 por dia de viagem para refeições, com nota fiscal.`

const quality = `O programa de qualidade de vida cuida da saúde física e mental do time.

## Academia

Todo mundo pode usar o Gympass no plano básico sem custo. Planos acima disso são descontados na folha.

## Terapia

A empresa cobre até 4 sessões por mês pela plataforma parceira, sem precisar dizer o motivo.`

const leadersGuide = `Guia para quem lidera pessoas na Árvore.

## Conversas de 1:1

Faça uma conversa individual com cada pessoa do time pelo menos a cada 15 dias e registre os combinados na Colmeia.

## Desligamento

Antes de falar com a pessoa, converse com o time de Gente. O desligamento nunca é comunicado por mensagem.`

const saved = (
  version: number,
  title: string,
  body: string,
  audience: 'everyone' | 'leaders',
  at: string | null,
) => ({
  version,
  title,
  audience,
  body,
  aiSections: [],
  savedAt: at ?? '2026-12-16T14:00:00Z',
  publishedAt: at,
})

function seed(): Policy[] {
  return [
    {
      id: 'example-how-we-work',
      slug: 'como-trabalhamos',
      createdAt: '2026-11-03T12:00:00Z',
      versions: [saved(1, 'Como trabalhamos', howWeWork, 'everyone', '2026-11-03T12:00:00Z')],
    },
    {
      id: 'example-travel',
      slug: 'politica-de-viagens',
      createdAt: '2026-11-03T12:00:00Z',
      versions: [
        saved(1, 'Política de viagens', travelV1, 'everyone', '2026-11-03T12:00:00Z'),
        saved(2, 'Política de viagens', travelV2, 'everyone', '2026-12-16T18:20:00Z'),
      ],
    },
    {
      id: 'example-quality',
      slug: 'qualidade-de-vida',
      createdAt: '2026-11-10T12:00:00Z',
      versions: [saved(1, 'Qualidade de vida', quality, 'everyone', '2026-11-10T12:00:00Z')],
    },
    {
      id: 'example-leaders',
      slug: 'guia-de-liderancas',
      createdAt: '2026-11-20T12:00:00Z',
      versions: [saved(1, 'Guia de lideranças', leadersGuide, 'leaders', '2026-11-20T12:00:00Z')],
    },
  ]
}

const state: { policies: Policy[]; notices: Notice[]; closed: Set<string> } = {
  policies: seed(),
  notices: [
    {
      id: 'example-notice-travel',
      policyId: 'example-travel',
      title: 'Política de viagens',
      version: 2,
      audience: 'everyone',
      message:
        'A política de viagens ganhou uma regra nova: a empresa paga até R$ 120 por dia de viagem para refeições, com nota fiscal. Leia a versão completa em https://colmeia.arvore.com.br/me/policies?policy=example-travel',
      edited: false,
      recipients: 152,
      status: 'proposed',
      sent: 0,
      decidedAt: null,
      createdAt: '2026-12-16T18:20:00Z',
    },
  ],
  closed: new Set(),
}

const suggestions = [
  {
    topic: 'auxílio creche',
    kind: 'unanswered' as const,
    asks: 4,
    people: 3,
    examples: [
      'Tem auxílio creche para quem tem filho pequeno?',
      'Qual o valor do auxílio creche e até que idade vale?',
      'Babá conta como creche para o auxílio?',
    ],
    lastAskedAt: '2026-12-16T15:10:00Z',
  },
  {
    topic: 'reembolso de viagem',
    kind: 'repeated' as const,
    asks: 5,
    people: 4,
    examples: ['Até quando posso pedir reembolso do hotel?', 'Onde peço o reembolso da viagem?'],
    lastAskedAt: '2026-12-15T11:40:00Z',
  },
]

export function exampleBoard(): Board {
  return {
    policies: state.policies.map(summarize),
    suggestions: suggestions.filter((item) => !state.closed.has(item.topic)),
    notices: state.notices.filter((notice) => notice.status !== 'dismissed'),
  }
}

export function exampleReadable(): ReadablePolicy[] {
  return readable(state.policies, { leads: false, manages: false })
}

export function examplePolicy(id: string): Editable {
  const policy = state.policies.find((item) => item.id === id)
  const version = policy ? (policy.versions.at(-1) ?? publishedVersion(policy)) : undefined
  if (!policy || !version) throw new Error('example policy not found')
  return { summary: summarize(policy), version }
}

export function exampleAnswer(question: string): Answer {
  if (/creche|bab[aá]/i.test(question))
    return {
      status: 'unknown',
      text: 'As políticas publicadas não respondem a isso. Avisei o time de Gente para completar o texto.',
    }
  if (/reembols|nota|hotel|viag/i.test(question))
    return {
      status: 'answered',
      text: 'Sim. Guarde a nota fiscal e peça o reembolso pela Colmeia em até 30 dias depois da volta. A hospedagem vai até R$ 380 por diária nas capitais.',
      citations: [
        { policyId: 'example-travel', title: 'Política de viagens', section: 'Reembolso' },
        { policyId: 'example-travel', title: 'Política de viagens', section: 'Hospedagem' },
      ],
    }
  return {
    status: 'answered',
    text: 'Cada time combina dois dias fixos por semana no escritório. Nos outros dias você trabalha de onde preferir, dentro do Brasil.',
    citations: [
      { policyId: 'example-how-we-work', title: 'Como trabalhamos', section: 'Dias no escritório' },
    ],
  }
}

const now = () => new Date().toISOString()

export function exampleCreate(draft: PolicyDraft): PolicySummary {
  const policy: Policy = {
    id: `example-${state.policies.length + 1}`,
    slug: `politica-${state.policies.length + 1}`,
    createdAt: now(),
    versions: [{ version: 1, ...draft, aiSections: [], savedAt: now(), publishedAt: null }],
  }
  state.policies.push(policy)
  return summarize(policy)
}

export function exampleSave(id: string, draft: PolicyDraft): PolicySummary {
  const policy = state.policies.find((item) => item.id === id)
  if (!policy) throw new Error('example policy not found')
  const latest = policy.versions.at(-1)
  const headings = new Set(sectionsOf(draft.body).map((section) => section.heading))
  const kept = (latest?.aiSections ?? []).filter((heading) => {
    const before = latest
      ? sectionsOf(latest.body).find((section) => section.heading === heading)?.text
      : undefined
    const after = sectionsOf(draft.body).find((section) => section.heading === heading)?.text
    return headings.has(heading) && before === after
  })
  if (latest && latest.publishedAt === null)
    Object.assign(latest, draft, { aiSections: kept, savedAt: now() })
  else
    policy.versions.push({
      version: (latest?.version ?? 0) + 1,
      ...draft,
      aiSections: [],
      savedAt: now(),
      publishedAt: null,
    })
  return summarize(policy)
}

export function examplePublish(id: string): { summary: PolicySummary; notice: Notice | null } {
  const policy = state.policies.find((item) => item.id === id)
  const latest = policy?.versions.at(-1)
  if (!policy || !latest || latest.publishedAt !== null) throw new Error('nothing to publish')
  latest.publishedAt = now()
  const notice: Notice = {
    id: `example-notice-${id}-${latest.version}`,
    policyId: id,
    title: latest.title,
    version: latest.version,
    audience: latest.audience,
    message: `O time de Gente atualizou "${latest.title}". Leia a versão nova em https://colmeia.arvore.com.br/me/policies?policy=${id}`,
    edited: false,
    recipients: latest.audience === 'leaders' ? 21 : 152,
    status: 'proposed',
    sent: 0,
    decidedAt: null,
    createdAt: now(),
  }
  state.notices.unshift(notice)
  return { summary: summarize(policy), notice }
}

export function exampleSuggestionMove(topic: string, move: SuggestionMove): PolicySummary | { ok: true } {
  if (move === 'undo') {
    state.closed.delete(topic)
    return { ok: true }
  }
  state.closed.add(topic)
  if (move === 'dismiss') return { ok: true }
  const policy = state.policies.find((item) => item.id === 'example-quality') as Policy
  const base = policy.versions.at(-1) as Policy['versions'][number]
  const heading = 'Auxílio creche'
  policy.versions.push({
    version: base.version + 1,
    title: base.title,
    audience: base.audience,
    body: `${base.body}\n\n## ${heading}\n\nQuem tem filhos de até [idade a definir] anos recebe [valor a definir] por mês para creche ou babá registrada. O pedido é feito pela Colmeia, com o comprovante de matrícula ou do registro.`,
    aiSections: [heading],
    savedAt: now(),
    publishedAt: null,
  })
  return summarize(policy)
}

export function exampleNoticeMove(id: string, move: NoticeMove, message?: string): Notice {
  const notice = state.notices.find((item) => item.id === id)
  if (!notice) throw new Error('example notice not found')
  if (move === 'approve')
    Object.assign(notice, {
      status: 'sent',
      sent: notice.recipients,
      message: message ?? notice.message,
      edited: message !== undefined,
      decidedAt: now(),
    })
  else if (move === 'dismiss') Object.assign(notice, { status: 'dismissed', decidedAt: now() })
  else Object.assign(notice, { status: 'proposed', decidedAt: null })
  return { ...notice }
}
