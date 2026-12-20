export const messages = {
  title: 'Fontes da evidência',
  help: 'A IA usa só as fontes marcadas nos rascunhos de avaliação e de PDI. Um time sem escolha própria usa a da empresa.',
  lead: {
    company: 'Vale para toda a empresa, menos os times em que a liderança escolheu outras.',
    team: 'Vale para as pessoas que você lidera.',
  },
  teamChoice: {
    label: 'Fontes do meu time',
    inherit: 'Usar a da empresa',
    own: 'Escolher para o meu time',
  },
  sources: {
    zumzum: { name: 'Zum-Zum', text: 'Reuniões gravadas e o feedback dito nelas' },
    slack: {
      name: 'Slack',
      text: 'Feedback já guardado de mensagens diretas. A Colmeia não lê mais feedback novo nelas',
    },
    github: { name: 'GitHub', text: 'PRs mesclados e revisões de PR' },
    propolis: { name: 'Própolis', text: 'Tarefas de iniciativa e pedidos entregues' },
  },
  notLinked: 'Ainda não ligada',
  failed: 'Não foi possível salvar. Tente de novo.',
  loading: 'Carregando as fontes da evidência',
  failure: {
    title: 'Não conseguimos carregar as fontes',
    text: 'Confira a conexão e tente de novo.',
    retry: 'Tentar de novo',
  },
} as const
