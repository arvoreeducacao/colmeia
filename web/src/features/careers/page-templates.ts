import Mustache from 'mustache'
import type { PageKey, PageSource } from '../../../../src/careers/pages/types.js'
import type { CareersPage, PublishedOpening } from '../../../../src/careers/types.js'
import { formatPay } from '../recruiting/format.js'
import { workplaceLabel } from './format.js'
import { messages } from './messages.js'

export type TemplateData = Record<string, unknown>

const careersStarter: PageSource = {
  html: `<header class="top">
  <b>{{company}}</b>
  <a href="#vagas">Vagas</a>
</header>
<section class="hero">
  <h1>{{headline}}</h1>
  {{#subheadline}}<p>{{subheadline}}</p>{{/subheadline}}
  {{#responseDays}}<p class="note">Toda candidatura recebe resposta em até {{responseDays}} dias.</p>{{/responseDays}}
</section>
<ul id="vagas" class="openings">
  {{#openings}}
  <li>
    <a href="{{url}}"><b>{{title}}</b> · {{team}}</a>
    <span>{{workplace}}{{#pay}} · {{pay}}{{/pay}}</span>
  </li>
  {{/openings}}
  {{^openings}}<li>Nenhuma vaga aberta agora.</li>{{/openings}}
</ul>
{{#benefits.length}}
<section class="benefits">
  <h2>Benefícios</h2>
  <ul>{{#benefits}}<li>{{label}}</li>{{/benefits}}</ul>
</section>
{{/benefits.length}}`,
  css: `body { margin: 0; font-family: system-ui, sans-serif; color: #1d1d1b; }
.top { display: flex; gap: 16px; align-items: center; padding: 16px 24px; border-bottom: 1px solid #e6e4df; }
.top a { color: inherit; }
.hero { padding: 48px 24px; background: #fbf4e8; }
.hero h1 { margin: 0; font-size: 40px; line-height: 1.1; }
.note { color: #5c5a55; }
.openings { list-style: none; margin: 0; padding: 0; }
.openings li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; padding: 16px 24px; border-bottom: 1px solid #e6e4df; }
.openings a { color: inherit; text-decoration: none; }
.benefits { padding: 24px; }
@media (max-width: 600px) { .hero { padding: 32px 20px; } .hero h1 { font-size: 30px; } }`,
}

const openingStarter: PageSource = {
  html: `<header class="top"><a href="{{careersUrl}}">{{company}}</a></header>
<main class="opening">
  <p class="team">{{team}}</p>
  <h1>{{title}}</h1>
  <p class="facts">{{workplace}}{{#contract}} · {{contract}}{{/contract}}{{#pay}} · {{pay}}{{/pay}}</p>
  <p>{{summary}}</p>
  <h2>O que você vai fazer</h2>
  <ul>{{#responsibilities}}<li>{{.}}</li>{{/responsibilities}}</ul>
  <h2>O que procuramos</h2>
  <ul>{{#requirements}}<li>{{.}}</li>{{/requirements}}</ul>
  <p><a class="apply" href="{{applyUrl}}">Candidatar-se</a></p>
</main>`,
  css: `body { margin: 0; font-family: system-ui, sans-serif; color: #1d1d1b; }
.top { padding: 16px 24px; border-bottom: 1px solid #e6e4df; }
.top a { color: inherit; font-weight: 600; text-decoration: none; }
.opening { max-width: 720px; margin: 0 auto; padding: 32px 24px; }
.team, .facts { color: #5c5a55; }
.opening h1 { font-size: 32px; line-height: 1.15; }
.apply { display: inline-block; padding: 12px 20px; border-radius: 8px; background: #23306b; color: #fff; text-decoration: none; }`,
}

const messageCss = `body { margin: 0; padding: 24px; font-family: system-ui, sans-serif; color: #1d1d1b; line-height: 1.5; }
p { margin: 0 0 12px; }`

const feedbackStarter: PageSource = {
  html: `<p>Oi, {{candidateName}}.</p>
<p>Obrigado por participar da seleção para {{openingTitle}}. Desta vez, seguimos com outras pessoas.</p>
<p>{{feedback}}</p>
<p>Seu cadastro fica no nosso banco de talentos para as próximas vagas.</p>
<p>Time de Gente da {{company}}</p>`,
  css: messageCss,
}

const offerStarter: PageSource = {
  html: `<p>Oi, {{candidateName}}!</p>
<p>Queremos você no time como {{openingTitle}}.</p>
<p>A proposta: {{pay}}, contrato {{contract}}, com início em {{startDate}}.</p>
<p>Responda esta mensagem para combinarmos os próximos passos.</p>
<p>Time de Gente da {{company}}</p>`,
  css: messageCss,
}

const inviteStarter: PageSource = {
  html: `<p>Oi, {{candidateName}}!</p>
<p>Você passou para a entrevista da vaga {{openingTitle}}.</p>
<p>Quando: {{when}}<br>Onde: {{where}}<br>Com: {{interviewer}}</p>
<p>Se o horário não der, responda esta mensagem que a gente remarca.</p>
<p>Time de Gente da {{company}}</p>`,
  css: messageCss,
}

const sampleOpenings = [
  {
    title: 'SDR Júnior',
    team: 'Vendas',
    workplace: 'Híbrido · Rio de Janeiro',
    pay: 'R$ 2.000 + comissão',
    url: '/careers/sdr-junior',
  },
  {
    title: 'Product Designer',
    team: 'Produto',
    workplace: 'Remoto',
    pay: 'R$ 9.000 a 12.000',
    url: '/careers/product-designer',
  },
]

export const pageTemplates: Record<PageKey, { starter: PageSource; sample: TemplateData }> = {
  careers: {
    starter: careersStarter,
    sample: {
      company: 'Colmeia Exemplo',
      headline: 'Construa com a gente, com IA do seu lado.',
      subheadline: null,
      responseDays: 2,
      openingsCount: sampleOpenings.length,
      openings: sampleOpenings,
      benefits: [{ label: 'Plano de saúde' }, { label: 'Auxílio-creche' }],
      contactUrl: 'https://example.com/contact',
      talentPoolUrl: 'https://example.com/talent-pool',
    },
  },
  opening: {
    starter: openingStarter,
    sample: {
      company: 'Colmeia Exemplo',
      title: 'SDR Júnior',
      team: 'Vendas',
      workplace: 'Híbrido · Rio de Janeiro',
      pay: 'R$ 2.000 + comissão',
      contract: 'CLT',
      summary: 'Você conversa com escolas que ainda não conhecem a gente e marca a primeira reunião.',
      responsibilities: ['Ligar e escrever para escolas', 'Registrar cada conversa no CRM'],
      requirements: ['Gostar de conversar', 'Organização com a própria agenda'],
      applyUrl: '/careers/sdr-junior/apply',
      careersUrl: '/careers',
    },
  },
  feedback: {
    starter: feedbackStarter,
    sample: {
      company: 'Colmeia Exemplo',
      candidateName: 'Pessoa Exemplo',
      openingTitle: 'SDR Júnior',
      feedback:
        'Sua resposta ao caso foi clara. Faltou mostrar como você seguiria a conversa depois do primeiro não.',
    },
  },
  offer: {
    starter: offerStarter,
    sample: {
      company: 'Colmeia Exemplo',
      candidateName: 'Pessoa Exemplo',
      openingTitle: 'SDR Júnior',
      pay: 'R$ 2.000 + comissão',
      contract: 'CLT',
      startDate: '5 de janeiro',
    },
  },
  invite: {
    starter: inviteStarter,
    sample: {
      company: 'Colmeia Exemplo',
      candidateName: 'Pessoa Exemplo',
      openingTitle: 'SDR Júnior',
      when: 'terça, 16 de dezembro, às 10h',
      where: 'Google Meet (o link chega no convite da agenda)',
      interviewer: 'Gestora de Vendas',
    },
  },
}

export function careersTemplateData(page: CareersPage): TemplateData {
  return {
    company: page.content.companyName,
    headline: page.content.headline,
    subheadline: page.content.subheadline,
    responseDays: page.content.responseDays,
    openingsCount: page.openings.length,
    openings: page.openings.map((opening) => ({
      title: opening.title,
      team: opening.team,
      workplace: workplaceLabel(opening.workplace),
      pay: opening.pay ? formatPay(opening.pay) : null,
      url: `/careers/${opening.slug}`,
    })),
    benefits: page.content.benefits.map((benefit) => ({ label: benefit.label })),
    contactUrl: page.content.contactUrl,
    talentPoolUrl: page.content.talentPoolUrl,
  }
}

export function openingTemplateData(opening: PublishedOpening, companyName: string): TemplateData {
  return {
    company: companyName,
    title: opening.title,
    team: opening.team,
    workplace: workplaceLabel(opening.workplace),
    pay: opening.pay ? formatPay(opening.pay) : null,
    contract: opening.contract ? messages.contract[opening.contract] : null,
    summary: opening.summary,
    responsibilities: opening.responsibilities,
    requirements: opening.requirements,
    applyUrl: `/careers/${opening.slug}/apply`,
    careersUrl: '/careers',
  }
}

export const frameContentSecurityPolicy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:; form-action 'none'"

const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function renderPageDocument(source: PageSource, data: TemplateData, title: string): string | null {
  let body: string
  try {
    body = Mustache.render(source.html, data, {})
  } catch {
    return null
  }
  const css = source.css.replace(/<\/?/g, '')
  return [
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${frameContentSecurityPolicy}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1"><base target="_top">',
    `<title>${escapeText(title)}</title><style>${css}</style></head><body>${body}</body></html>`,
  ].join('')
}
