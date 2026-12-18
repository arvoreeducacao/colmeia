export const MEMORY_PREFIX = 'memory:'

export const memoryText = {
  saved: (note: string, page: string) =>
    `Anotado: _${note}_\nVocê vê e apaga o que a Colmeia sabe sobre você em <${page}|O que a Colmeia sabe>.`,
  refused:
    'Isso eu não guardo: a memória da Colmeia não leva saúde, salário, canal de escuta, respostas de pesquisa nem o que foi dito em 1:1.',
  empty:
    'Não entendi o que você quer que eu lembre. Diga, por exemplo, como prefere que eu chame você ou o melhor horário para receber mensagens.',
  full: (page: string) =>
    `A sua memória já tem notas demais. Apague alguma em <${page}|O que a Colmeia sabe> e me escreva de novo.`,
  unavailable: 'Não consegui anotar agora. Tente de novo em alguns minutos.',
}
