import type { Mine } from './api.js'

const p = (id: string, name: string) => ({ id, name })

export function exampleMine(): Mine {
  return {
    enabled: true,
    leader: p('p-helena', 'Helena Castro'),
    people: [
      p('p-caio', 'Caio Ramos'),
      p('p-davi', 'Davi Nunes'),
      p('p-elisa', 'Elisa Prado'),
      p('p-fabio', 'Fábio Lima'),
      p('p-gabi', 'Gabriela Souto'),
    ],
    received: [
      {
        id: 'f-1',
        giver: p('p-caio', 'Caio Ramos'),
        topic: 'o lançamento do app novo',
        deliveredAt: '2027-03-04T15:20:00.000Z',
        sharedWithLeader: true,
        sbi: {
          situation: 'Na revisão do lançamento, na terça passada, com o time de produto inteiro na sala.',
          behavior:
            'Você trouxe os três riscos de pagamento antes de qualquer pessoa, com os números do teste em mãos.',
          impact:
            'O time adiou um passo arriscado e evitou uma semana de retrabalho. Eu saí da reunião sabendo o que fazer.',
        },
      },
      {
        id: 'f-2',
        giver: p('p-elisa', 'Elisa Prado'),
        topic: null,
        deliveredAt: '2027-02-18T11:05:00.000Z',
        sharedWithLeader: false,
        sbi: {
          situation: 'Na conversa com o cliente de Recife, no dia 12.',
          behavior: 'Você interrompeu o cliente duas vezes para responder antes de ele terminar a pergunta.',
          impact:
            'Ele repetiu a dúvida no fim e a reunião passou do horário. Vale deixar a pergunta chegar ao fim.',
        },
      },
    ],
    requested: [
      {
        id: 'r-1',
        giver: p('p-davi', 'Davi Nunes'),
        topic: 'a migração do cadastro',
        status: 'asked',
        createdAt: '2027-03-05T12:00:00.000Z',
      },
    ],
    given: [
      {
        id: 'g-1',
        receiver: p('p-fabio', 'Fábio Lima'),
        topic: null,
        status: 'confirming',
        requested: true,
        createdAt: '2027-03-05T09:00:00.000Z',
        sbi: {
          situation: 'No plantão de sexta, quando o pagamento caiu às 18h.',
          behavior: 'Você abriu a sala de crise em dez minutos e escreveu o passo a passo para quem chegava.',
          impact: 'Voltamos ao ar em meia hora e ninguém precisou perguntar o que fazer.',
        },
      },
    ],
    team: [],
  }
}
