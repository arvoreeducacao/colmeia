export const agentMessages = {
  title: 'Agente de segurança',
  subtitle: 'Tira sua dúvida de golpe. Responde na hora.',
  greeting:
    'Oi, {name}. Me mande o que te deixou em dúvida: um e-mail, uma mensagem ou uma ligação. Eu te dou as pistas para decidir.',
  threadLabel: 'Conversa com o agente de segurança',
  you: 'Você',
  agent: 'Agente',
  quickLabel: 'Perguntas prontas',
  quick: [
    { text: 'Esse e-mail é golpe?', send: false },
    { text: 'Esse link é seguro?', send: false },
    { text: 'Me pediram minha senha', send: false },
    { text: 'Acho que caí num golpe', send: true },
  ],
  field: 'Cole a mensagem ou faça uma pergunta',
  send: 'Enviar',
  thinking: 'Conferindo',
  privacy: 'O agente não guarda o que você cola aqui.',
  verdicts: {
    likely_scam: 'Provável golpe',
    suspicious: 'Suspeito',
    safe: 'Sem sinais claros',
  },
  errors: {
    rateLimited: 'Você mandou muitas perguntas seguidas. Espere um minuto e tente de novo.',
    failed: 'Não consegui responder agora. Tente de novo em instantes.',
  },
  fallback: {
    opening: {
      likely_scam: 'Isso é provável golpe.',
      suspicious: 'Isso é suspeito.',
      safe: 'Não vi sinais claros de golpe, mas confira com cuidado.',
    },
    compromised:
      'Você disse que já digitou a senha: troque a sua senha agora, neste serviço e onde você usa a mesma senha.',
    signals: {
      credential: 'Nunca digite senha ou dados a partir desta mensagem.',
      payment: 'Não pague nem faça Pix por este pedido sem confirmar antes.',
      attachment: 'Não abra o anexo nem o arquivo do link.',
      lookalike: 'O endereço parece oficial, mas o domínio é diferente.',
      urgency: 'A pressa é tática: pare e confira com calma.',
      link: 'Não clique no link; confira o domínio antes.',
    },
    reportTo:
      'Encaminhe esta mensagem para o time de segurança, no e-mail {email}, e não responda até alguém verificar.',
    reportOfficial:
      'Reporte esta mensagem ao time de segurança pelo canal oficial da empresa e não responda até alguém verificar.',
    closing: 'Na dúvida, confirme pelo canal oficial que você já conhece.',
  },
  technical: {
    title: 'Detalhe técnico',
    domains: 'Domínios: {list}',
    noDomains: 'Nenhum domínio no texto.',
    links: { zero: 'Nenhum link', one: '1 link', other: '{count} links' },
    note: 'Classificação pelo texto colado. Para conferir SPF, DKIM e DMARC, peça o cabeçalho original da mensagem.',
  },
  entry: {
    title: 'Recebeu algo estranho?',
    text: 'Cole a mensagem e o agente diz se é golpe.',
    action: 'Perguntar ao agente',
  },
} as const
