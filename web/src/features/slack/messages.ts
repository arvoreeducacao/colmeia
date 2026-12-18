export const messages = {
  title: 'Meu Slack',
  loading: 'Carregando a conexão com o Slack',
  loadError: {
    title: 'Não conseguimos abrir o Meu Slack',
    text: 'Confira a conexão e tente de novo.',
    retry: 'Tentar de novo',
  },
  connection: {
    notConnected: 'Slack não conectado',
    notConnectedText: 'Conecte com a sua conta de trabalho. Você desconecta quando quiser.',
    connect: 'Conectar meu Slack',
    disconnect: 'Desconectar',
    since: 'Conectado desde {date} · só leitura',
    connectedNoDate: 'Conectado · só leitura',
    unavailable: 'A conexão com o Slack ainda não está ligada',
    unavailableText: 'Quando ela estiver pronta, o botão de conectar aparece aqui.',
  },
  confirm: {
    title: 'Desconectar o Slack?',
    text: 'A Colmeia apaga o acesso agora e para de ler as suas conversas. Um caso de conduta já aberto continua com quem recebe o canal de escuta.',
    confirm: 'Confirmar',
    cancel: 'Cancelar',
    failed: 'Não foi possível desconectar o Slack. Tente de novo.',
    done: 'Slack desconectado.',
  },
  results: {
    connected: {
      title: 'Slack conectado.',
      text: 'A Colmeia passa a ler os canais públicos em que você está e as conversas diretas em que todas as pessoas conectaram, e anota o feedback que a liderança dá nas mensagens diretas.',
    },
    other_account: {
      title: 'Essa conta do Slack não é a sua conta de trabalho.',
      text: 'Entre no Slack com o seu e-mail da empresa e conecte de novo.',
    },
    access_denied: { title: 'Você cancelou a conexão.', text: 'Nada foi lido.' },
    missing_scope: {
      title: 'O Slack não deu a permissão de leitura.',
      text: 'Conecte de novo e aceite todas as permissões.',
    },
    invalid_state: { title: 'Não foi possível conectar o Slack.', text: 'Tente de novo.' },
    oauth_failed: { title: 'Não foi possível conectar o Slack.', text: 'Tente de novo.' },
    sign_in_required: { title: 'Entre na Colmeia e conecte de novo.', text: '' },
  },
  closeNotice: 'Fechar aviso',
  reading: {
    reads: {
      title: 'O que a Colmeia lê',
      items: [
        { title: 'Os canais públicos em que você está', text: 'Só os que você já vê no seu Slack.' },
        {
          title: 'Suas mensagens diretas e grupos de mensagem direta',
          text: 'Só as conversas em que todas as pessoas também conectaram o Slack.',
        },
        { title: 'Só leitura', text: 'A Colmeia nunca escreve, apaga nem reage no seu Slack.' },
      ],
    },
    output: {
      title: 'O que sai dessa leitura',
      items: [
        {
          title: 'Temas de clima do time',
          text: 'Só temas que juntam 5 pessoas ou mais, sem nome e sem citação.',
        },
        {
          title: 'Feedback da liderança',
          text: 'Quando a liderança dá feedback numa mensagem direta com alguém do time dela, a IA guarda só esse trecho como evidência de feedback e avaliação. Só as duas pessoas leem o trecho.',
        },
        {
          title: 'Caso de conduta grave, como assédio',
          text: 'Vai em sigilo só para quem recebe o canal de escuta, com a conversa como prova.',
        },
      ],
    },
    never: {
      title: 'O que nunca aparece, fora caso de conduta grave',
      items: [
        'Suas mensagens para Gente ou quem administra a Colmeia',
        'O que você escreve à sua liderança. Da conversa com ela, só fica o feedback que ela dá a você',
        'Conversa inteira, fora a prova de um caso de conduta',
        'Conversa com alguém que não conectou o Slack',
        'Canais privados',
      ],
    },
  },
} as const
