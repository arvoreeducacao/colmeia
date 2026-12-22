import type { FeedbackItem, Mine } from './api.js'

const p = (id: string, name: string) => ({ id, name })

const paula = p('p-paula', 'Paula Nunes')
const lucas = p('p-lucas', 'Lucas Andrade')
const ana = p('p-ana', 'Ana Reis')
const debora = p('p-debora', 'Débora Falcão')
const caio = p('p-caio', 'Caio Prado')
const teo = p('p-teo', 'Téo Lins')
const renata = p('p-renata', 'Renata Prado')

const daysAgo = (days: number, hour: number) => {
  const at = new Date()
  at.setDate(at.getDate() - days)
  at.setHours(hour, 0, 0, 0)
  return at.toISOString()
}

const heard = (
  id: string,
  at: string,
  where: FeedbackItem['where'],
  item: Pick<FeedbackItem, 'giver' | 'receiver' | 'leader' | 'text'> & Partial<FeedbackItem>,
): FeedbackItem => ({
  id,
  source: 'heard',
  at,
  where,
  topic: null,
  conversationId: `c-${id}`,
  sbi: null,
  suggestion: null,
  ...item,
})

export function exampleMine(): Mine {
  return {
    enabled: true,
    leads: true,
    people: [ana, caio, debora, lucas, renata, teo],
    waiting: [
      heard('w-1', daysAgo(0, 10), 'one_on_one', {
        giver: paula,
        receiver: lucas,
        leader: null,
        text: 'Você trouxe os riscos do pagamento antes de todo mundo, com os números na mão. Isso evitou uma semana de retrabalho.',
      }),
      heard('w-2', daysAgo(1, 16), 'meeting', {
        giver: paula,
        receiver: ana,
        leader: teo,
        text: 'O resumo chegou depois da reunião, e a gente decidiu sem ele.',
        suggestion:
          'Ana, ontem o resumo só chegou depois da reunião, e a gente decidiu sem ele. Na próxima, você consegue mandar na véspera?',
      }),
    ],
    received: [
      heard('r-1', daysAgo(0, 9), 'one_on_one', {
        giver: debora,
        receiver: paula,
        leader: debora,
        text: 'Você deixou o cliente terminar a pergunta antes de responder, e a conversa foi mais curta. Continue assim nas próximas visitas.',
      }),
      {
        ...heard('r-2', daysAgo(6, 11), 'written', {
          giver: caio,
          receiver: paula,
          leader: debora,
          text: null,
        }),
        source: 'written',
        conversationId: null,
        topic: 'o lançamento',
        sbi: {
          situation: 'Na revisão do lançamento, na quarta, com o time de suporte na sala.',
          behavior: 'Você ouviu o suporte primeiro e mudou a data sem defender o plano antigo.',
          impact: 'O time saiu com uma data que consegue cumprir.',
        },
      },
      heard('r-3', daysAgo(11, 15), 'meeting', {
        giver: teo,
        receiver: paula,
        leader: debora,
        text: 'A pauta chegou na hora da reunião, e o time não conseguiu se preparar.',
      }),
    ],
    given: [
      heard('g-1', daysAgo(5, 14), 'one_on_one', {
        giver: paula,
        receiver: renata,
        leader: null,
        text: 'Na apresentação de terça, os exemplos vieram antes dos números, e todo mundo entendeu.',
      }),
    ],
    team: [
      heard('t-1', daysAgo(0, 11), 'meeting', {
        giver: teo,
        receiver: lucas,
        leader: null,
        conversationId: null,
        text: 'Você respondeu à escola no mesmo dia e já com a planilha pronta. Eu consegui fechar a visita.',
      }),
      heard('t-2', daysAgo(1, 13), 'chat', {
        giver: ana,
        receiver: renata,
        leader: null,
        conversationId: null,
        text: 'A demanda chegou sem prazo, e eu passei na frente de outra que era mais urgente.',
      }),
      heard('g-1', daysAgo(5, 14), 'one_on_one', {
        giver: paula,
        receiver: renata,
        leader: null,
        text: 'Na apresentação de terça, os exemplos vieram antes dos números, e todo mundo entendeu.',
      }),
    ],
    open: [{ id: 'o-1', giver: caio, receiver: paula, topic: 'a migração do cadastro', status: 'asked' }],
  }
}
