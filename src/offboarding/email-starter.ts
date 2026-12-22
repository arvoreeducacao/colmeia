export const LAST_DAY = '{ultimo_dia}'
export const PAY_BY = '{prazo_rescisao}'

export const exitEmailNames = {
  severance: 'E-mail da rescisão',
  questions: 'E-mail de dúvidas comuns',
  nextSteps: 'E-mail de próximos passos',
} as const

const subjects: Record<string, string> = {
  [exitEmailNames.severance]: 'Os próximos passos da sua saída',
  [exitEmailNames.nextSteps]: 'Os próximos passos da sua saída',
  [exitEmailNames.questions]: 'Dúvidas comuns sobre a sua saída',
}

export const exitEmailSubject = (stepName: string) => subjects[stepName] ?? stepName

export const exitEmailDocuments = [
  {
    title: exitEmailNames.severance,
    body: [
      `Oi, {nome}! Este e-mail reúne os próximos passos da sua saída da {empresa}. O seu último dia é ${LAST_DAY}.`,
      `Rescisão\nO pagamento sai até ${PAY_BY}. [cole aqui como os documentos da rescisão chegam para assinar]`,
      'Exame demissional\n[cole aqui a clínica, o endereço e o horário de atendimento]',
      'Computador e acessórios\n[cole aqui como devolver os equipamentos]',
      'Qualquer dúvida, é só responder este e-mail.',
    ].join('\n\n'),
  },
  {
    title: exitEmailNames.questions,
    body: [
      'Oi, {nome}! Reunimos aqui as dúvidas mais comuns de quem está saindo da {empresa}.',
      `Quando a rescisão é paga?\nAté ${PAY_BY}.`,
      'O que acontece com o plano de saúde?\n[cole aqui até quando o plano vale e como pedir para continuar]',
      'Como ficam o FGTS e o seguro-desemprego?\n[cole aqui o que vale para este tipo de saída]',
      'Onde encontro os holerites e o informe de rendimentos?\n[cole aqui o caminho]',
      'O acesso à plataforma da Árvore continua?\n[cole aqui se continua e até quando]',
      'Com quem falo depois da saída?\n[cole aqui o contato do DP]',
      'Agradecemos por tudo o que você construiu com a gente.',
    ].join('\n\n'),
  },
] as const

export const contractorEmailDocuments = [
  {
    title: exitEmailNames.nextSteps,
    body: [
      `Oi, {nome}! Este e-mail reúne os próximos passos do encerramento do seu contrato com a {empresa}. O seu último dia é ${LAST_DAY}.`,
      'Encerramento do contrato\n[cole aqui como o documento chega para assinar]',
      'Última nota fiscal\n[cole aqui até quando emitir a nota e quando o pagamento sai]',
      'Computador e acessórios\n[cole aqui como devolver os equipamentos]',
      'Qualquer dúvida, é só responder este e-mail.',
    ].join('\n\n'),
  },
  {
    title: exitEmailNames.questions,
    body: [
      'Oi, {nome}! Reunimos aqui as dúvidas mais comuns de quem está encerrando o contrato com a {empresa}.',
      'Quando sai o último pagamento?\n[cole aqui a data e o que a última nota inclui]',
      'O que acontece com os benefícios?\n[cole aqui quais terminam e em que dia, ou apague este trecho]',
      'O acesso à plataforma da Árvore continua?\n[cole aqui se continua e até quando]',
      'Com quem falo depois da saída?\n[cole aqui o contato]',
      'Agradecemos por tudo o que você construiu com a gente.',
    ].join('\n\n'),
  },
] as const
