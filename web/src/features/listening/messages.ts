export const listeningMessages = {
  inbox: {
    title: 'Canal de escuta',
    help: 'Só quem recebe o canal lê os relatos. Quem relata pode tirar alguém da lista de leitura, e esse relato não aparece para essa pessoa. Cada abertura fica registrada.',
    waiting: {
      zero: 'Nenhum relato espera resposta',
      one: '1 relato espera resposta',
      other: '{count} relatos esperam resposta',
    },
    search: 'Buscar protocolo',
    filter: {
      label: 'Situação dos relatos',
      open: 'Abertos',
      closed: 'Encerrados',
      all: 'Todos',
    },
    caption: 'Relatos do canal de escuta',
    columns: {
      protocol: 'Protocolo',
      situation: 'Situação',
      reporter: 'Quem relatou',
      channel: 'Entrada',
      received: 'Recebido em',
      last: 'Última mensagem',
    },
    situation: {
      new: 'Novo',
      waiting: 'Espera resposta',
      in_review: 'Em análise',
      closed: 'Encerrado',
    },
    waitingFor: {
      zero: 'desde hoje',
      one: 'há 1 dia',
      other: 'há {count} dias',
    },
    receivedLabel: 'recebido em',
    reporter: { anonymous: 'Anônimo', identified: 'Com nome' },
    channel: { slack: 'Slack', web: 'Página' },
    noMessages: 'Sem mensagens',
    lastFrom: { reporter: 'de quem relatou', recipient: 'de quem recebe' },
    messageCount: { zero: 'nenhuma mensagem', one: '1 mensagem', other: '{count} mensagens' },
    loading: 'Carregando os relatos',
    failure: {
      title: 'Não conseguimos carregar os relatos.',
      text: 'Confira a conexão e tente de novo.',
      retry: 'Tentar de novo',
    },
    forbidden: {
      title: 'Só quem recebe o canal lê os relatos',
      text: 'O time de Gente define quem recebe, nas configurações. Se você deveria receber, fale com ele.',
    },
    empty: {
      open: {
        title: 'Nenhum relato aberto',
        text: 'Quando alguém relatar pelo Slack ou pela página, o relato chega aqui e você recebe um aviso no Slack.',
      },
      closed: { title: 'Nenhum relato encerrado', text: 'Os relatos que você encerrar ficam aqui.' },
      all: {
        title: 'Nenhum relato ainda',
        text: 'Quando alguém relatar pelo Slack ou pela página, o relato chega aqui e você recebe um aviso no Slack.',
      },
      search: { title: 'Nenhum protocolo com esse código', text: 'Confira as letras e os números.' },
    },
  },
} as const
