import type { OwnLinks, QuickLink } from './api.js'

const day = '2026-12-21T13:00:00.000Z'
const base = 'https://docs.example.com'

export const exampleLinks = (): QuickLink[] => [
  {
    id: '00000000-0000-4000-8000-000000000001',
    place: 'benefits',
    title: 'Qualidade de Vida no Trabalho',
    note: 'Todos os benefícios CLT, com o que cobre e como usar',
    url: `${base}/clt`,
    contracts: ['clt'],
    updatedAt: day,
  },
  {
    id: '00000000-0000-4000-8000-000000000002',
    place: 'benefits',
    title: 'Benefícios PJ 2026',
    note: 'O que a Árvore oferece para quem é PJ',
    url: `${base}/pj`,
    contracts: ['pj'],
    updatedAt: day,
  },
  {
    id: '00000000-0000-4000-8000-000000000003',
    place: 'benefits',
    title: 'Árvore para Minha Família',
    note: 'Acesso à Árvore para alguém da sua família',
    url: `${base}/family`,
    contracts: [],
    updatedAt: day,
  },
  {
    id: '00000000-0000-4000-8000-000000000004',
    place: 'journey',
    title: 'Foto e assinatura de e-mail',
    note: 'Para o perfil, o Slack e o e-mail',
    url: `${base}/photo`,
    contracts: [],
    updatedAt: day,
  },
]

export const exampleOwnLinks = (): OwnLinks => ({
  contract: 'clt',
  needsContract: false,
  links: exampleLinks().filter((link) => !link.contracts.includes('pj')),
})
