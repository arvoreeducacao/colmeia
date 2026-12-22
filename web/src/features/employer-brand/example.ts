import type { Brand, BrandChange } from './api.js'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const initial: Brand = {
  reviews: [
    {
      id: id(1),
      source: 'glassdoor',
      kind: 'employee_review',
      count: 1,
      rating: 3,
      title: 'Time bom, mas ninguém sabe dizer qual é o próximo cargo',
      url: 'https://www.glassdoor.com/Reviews/example-RVW1.htm',
      receivedAt: '2026-12-22T12:12:00.000Z',
      readAt: null,
    },
    {
      id: id(2),
      source: 'glassdoor',
      kind: 'employee_review',
      count: 1,
      rating: 5,
      title: 'Autonomia de verdade',
      url: 'https://www.glassdoor.com/Reviews/example-RVW2.htm',
      receivedAt: '2026-12-15T13:00:00.000Z',
      readAt: '2026-12-15T15:00:00.000Z',
    },
    {
      id: id(3),
      source: 'glassdoor',
      kind: 'interview_review',
      count: 1,
      rating: 2,
      title: 'Processo longo demais',
      url: 'https://www.glassdoor.com/Reviews/example-RVW3.htm',
      receivedAt: '2026-12-11T13:00:00.000Z',
      readAt: '2026-12-11T15:00:00.000Z',
    },
  ],
  mentions: [
    {
      id: id(11),
      source: 'linkedin',
      site: 'linkedin.com',
      url: 'https://www.linkedin.com/posts/example-1',
      title: 'Três meses de casa e a primeira noite de autógrafos',
      excerpt: 'Conta como foi acompanhar um evento em uma escola logo no começo e elogia o time.',
      publishedOn: '2026-12-18',
      foundAt: '2026-12-19T10:00:00.000Z',
      dismissed: false,
    },
    {
      id: id(12),
      source: 'linkedin',
      site: 'linkedin.com',
      url: 'https://www.linkedin.com/posts/example-2',
      title: 'Processo seletivo com retorno em todas as etapas',
      excerpt: 'A pessoa não passou, mas agradece por ter recebido resposta em cada etapa.',
      publishedOn: '2026-12-04',
      foundAt: '2026-12-05T10:00:00.000Z',
      dismissed: false,
    },
    {
      id: id(13),
      source: 'web',
      site: 'portal-educacao.example',
      url: 'https://portal-educacao.example/contratar-2027',
      title: 'Oito empresas de educação que vão contratar em 2027',
      excerpt: 'A lista cita a empresa entre as que abrem vagas remotas.',
      publishedOn: '2026-11-27',
      foundAt: '2026-11-28T10:00:00.000Z',
      dismissed: false,
    },
    {
      id: id(14),
      source: 'web',
      site: 'blog.example',
      url: 'https://blog.example/cultura',
      title: 'Como um time remoto mantém a cultura',
      excerpt: 'Fala dos encontros do time e da ajuda entre as pessoas.',
      publishedOn: null,
      foundAt: '2026-11-20T10:00:00.000Z',
      dismissed: false,
    },
  ],
  themes: [
    {
      id: id(21),
      tone: 'praise',
      title: 'As pessoas se ajudam',
      reviewIds: [id(1)],
      mentionIds: [id(11), id(14)],
      dismissed: false,
    },
    {
      id: id(22),
      tone: 'complaint',
      title: 'Falta clareza sobre o próximo passo',
      reviewIds: [id(1), id(3)],
      mentionIds: [id(12)],
      dismissed: false,
    },
  ],
  terms: { search: ['trabalhar na Exemplo', 'Exemplo Educação'], ignore: ['exemplo de planta'] },
  sources: {
    glassdoor: { state: 'on', lastReceivedAt: '2026-12-22T12:12:00.000Z' },
    search: { state: 'done', lastDoneAt: '2026-12-22T10:00:00.000Z' },
  },
  slack: true,
}

let brand = initial

export const exampleBrand = (): Brand => brand

export function applyChange(current: Brand, change: BrandChange): Brand {
  switch (change.kind) {
    case 'read':
      return {
        ...current,
        reviews: current.reviews.map((review) =>
          review.id === change.id
            ? { ...review, readAt: change.read ? new Date().toISOString() : null }
            : review,
        ),
      }
    case 'dismiss_mention':
      return {
        ...current,
        mentions: current.mentions.map((mention) =>
          mention.id === change.id ? { ...mention, dismissed: change.dismissed } : mention,
        ),
      }
    case 'dismiss_theme':
      return {
        ...current,
        themes: current.themes.map((theme) =>
          theme.id === change.id ? { ...theme, dismissed: change.dismissed } : theme,
        ),
      }
    case 'terms':
      return { ...current, terms: change.terms }
    case 'search':
      return {
        ...current,
        sources: { ...current.sources, search: { ...current.sources.search, state: 'running' } },
      }
  }
}

export function exampleChange(change: BrandChange): Brand {
  brand = applyChange(brand, change)
  return brand
}
