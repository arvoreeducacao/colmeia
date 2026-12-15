export const messages = {
  orgChart: {
    title: 'Organograma',
    people: { zero: 'nenhuma pessoa', one: '{count} pessoa', other: '{count} pessoas' },
    arriving: { zero: '', one: '{count} chegando', other: '{count} chegando' },
    search: 'Buscar pessoa ou área',
    results: { zero: 'Nada encontrado', one: '{count} resultado', other: '{count} resultados' },
    views: { label: 'Ver como', areas: 'Áreas', list: 'Lista' },
    zoom: { label: 'Zoom', out: 'Diminuir', in: 'Aumentar', reset: 'Tamanho original' },
    arrivingOn: 'chega {date}',
    arrivingSoon: 'chega em breve',
    noLead: 'Sem liderança',
    leads: 'lidera o time',
    headcount: { zero: 'nenhuma pessoa', one: '{count} pessoa', other: '{count} pessoas' },
    empty: {
      title: 'Nenhum time cadastrado ainda',
      text: 'O organograma aparece assim que os times e as lideranças estiverem no Enxame.',
    },
    loading: 'Carregando o organograma',
    error: {
      title: 'Não conseguimos carregar o organograma',
      text: 'Tente de novo em alguns segundos.',
      retry: 'Tentar de novo',
    },
  },
} as const
