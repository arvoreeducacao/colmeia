import type { PeopleRequests } from './api.js'

const base = 'https://requests.example.com'
const day = (date: string) => `${date}T13:00:00.000Z`

export function examplePeopleRequests(): PeopleRequests {
  return {
    board: {
      name: 'Gente',
      description:
        'Peça aqui acesso à plataforma para a família, benefícios e documentos. Saúde, plano de saúde, salário e folha: fale direto com o DP. Conduta e assédio: use o canal de escuta.',
      newRequestUrl: `${base}/b/gente/new`,
    },
    requests: [
      {
        id: 'GEN-12',
        url: `${base}/r/GEN-12`,
        title: 'Acesso à plataforma para os meus pais',
        stageLabel: 'Com quem pediu',
        waitingOnYou: true,
        createdAt: day('2026-12-18'),
      },
      {
        id: 'GEN-14',
        url: `${base}/r/GEN-14`,
        title: 'Trocar parte do vale-refeição por alimentação',
        stageLabel: 'Em análise',
        waitingOnYou: false,
        createdAt: day('2026-12-21'),
      },
      {
        id: 'GEN-9',
        url: `${base}/r/GEN-9`,
        title: 'Declaração de vínculo para a faculdade',
        stageLabel: 'Em andamento',
        waitingOnYou: false,
        createdAt: day('2026-12-15'),
      },
    ],
  }
}
