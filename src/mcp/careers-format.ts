import Mustache from 'mustache'
import {
  maxCssLength,
  maxHtmlLength,
  type PageKey,
  type PageSource,
  pageKinds,
} from '../careers/pages/types.js'

export type PageFormat = {
  shownAt: string
  fields: Record<string, string>
  sample: Record<string, unknown>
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

const candidateFields = {
  company: 'text: company name',
  candidateName: 'text: full name of the candidate',
  openingTitle: 'text: title of the opening',
}

export const pageFormats: Record<PageKey, PageFormat> = {
  careers: {
    shownAt: '/careers, the public list of openings',
    fields: {
      company: 'text: company name',
      headline: 'text: main sentence of the page',
      subheadline: 'text or empty: sentence under the headline',
      responseDays: 'number or empty: days within which every application gets an answer',
      openingsCount: 'number: open openings',
      openings:
        'list: one item per open opening, with title, team, workplace (text such as "Híbrido · Rio de Janeiro"), pay (text or empty) and url (link to the opening page)',
      benefits: 'list: one item per benefit, with label',
      contactUrl: 'url or empty: contact link of the people team',
      talentPoolUrl: 'url or empty: link to join the talent pool',
    },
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
    shownAt: '/careers/<opening>, the page of each published opening',
    fields: {
      company: 'text: company name',
      title: 'text: title of the opening',
      team: 'text: team of the opening',
      workplace: 'text: remote, hybrid or on site, with the city',
      pay: 'text or empty: pay range',
      contract: 'text or empty: contract type, such as CLT',
      summary: 'text: one paragraph about the job',
      responsibilities: 'list of text: what the person will do; print each item with {{.}}',
      requirements: 'list of text: what the opening asks for; print each item with {{.}}',
      applyUrl: 'url: link to the application form',
      careersUrl: 'url: link back to the list of openings',
    },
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
    shownAt: 'the message a rejected candidate receives',
    fields: { ...candidateFields, feedback: 'text: the feedback written for this candidate' },
    sample: {
      company: 'Colmeia Exemplo',
      candidateName: 'Pessoa Exemplo',
      openingTitle: 'SDR Júnior',
      feedback:
        'Sua resposta ao caso foi clara. Faltou mostrar como você seguiria a conversa depois do primeiro não.',
    },
  },
  offer: {
    shownAt: 'the message with the job offer',
    fields: {
      ...candidateFields,
      pay: 'text: pay of the offer',
      contract: 'text: contract type',
      startDate: 'text: start date, already written in words',
    },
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
    shownAt: 'the interview invitation',
    fields: {
      ...candidateFields,
      when: 'text: day and time, already written in words',
      where: 'text: place or video call',
      interviewer: 'text: who runs the interview',
    },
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

export const pageRules = {
  files: {
    html: 'index.html: the body of the page only, without <html>, <head> or <body>. It is a Mustache template filled with the page fields.',
    css: 'styles.css: every style of the page. Style attributes and <style> tags are removed from the HTML.',
  },
  template: [
    '{{field}} prints a field, always escaped.',
    '{{#list}}...{{/list}} repeats for each item of a list, and shows the block when a field is not empty.',
    '{{^field}}...{{/field}} shows the block when a field is empty or a list has no items.',
    '{{.}} prints the current item of a list of text.',
    '{{{field}}} and {{&field}} are turned into {{field}}; partials ({{> name}}) are removed.',
    'An unclosed section is refused with template_syntax and the detail.',
  ],
  removed: [
    'script, iframe, frame, form, input, button, textarea, select, object, embed, meta, link and base tags',
    '<style> tags and style attributes',
    'on* event attributes and javascript: links',
    'CSS @import, expression(), behavior, -moz-binding, "<" and backslashes',
  ],
  allowed: {
    tags: 'the common text, layout, list and table tags (header, nav, main, section, article, aside, footer, h1 to h6, p, a, ul, ol, li, table and so on), plus img, picture, source, svg, path, circle, rect and g',
    attributes:
      'class, id, lang, dir, title, role, aria-* and data-* on every tag; href on links (https, mailto, tel); src, srcset, alt, width, height, loading and decoding on img; srcset, media and type on source; the drawing attributes of svg shapes',
    links: 'links open in the whole window (target _top), with rel noopener noreferrer',
    images: 'https addresses or data URIs; there is no file upload, so host images elsewhere or inline them',
    fonts: 'only through @font-face with an https or data URL; <link> and @import are removed',
  },
  rendering:
    'The page renders inside a sandboxed frame with no scripts. Content-Security-Policy: default-src none; styles inline; images and fonts from https or data.',
  limits: {
    htmlCharacters: maxHtmlLength,
    cssCharacters: maxCssLength,
    requestBytes: 400_000,
  },
  versions:
    'Each save creates a new version and keeps the older ones. Publishing chooses which version people see; any older version can be published again.',
}

const frameContentSecurityPolicy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:; form-action 'none'"

const escapeText = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function renderPreview(page: PageKey, source: PageSource): string {
  const body = Mustache.render(source.html, pageFormats[page].sample, {})
  const css = source.css.replace(/<\/?/g, '')
  return [
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${frameContentSecurityPolicy}">`,
    '<meta name="viewport" content="width=device-width, initial-scale=1"><base target="_top">',
    `<title>${escapeText(page)}</title><style>${css}</style></head><body>${body}</body></html>`,
  ].join('')
}

export function pageFormat(page: PageKey) {
  const format = pageFormats[page]
  return {
    page,
    kind: pageKinds[page],
    shownAt: format.shownAt,
    fields: format.fields,
    sample: format.sample,
  }
}
