import type { FlowDefinition, FlowStepDefinition } from '../flows/model.js'

const step = (input: Partial<FlowStepDefinition> & Pick<FlowStepDefinition, 'key' | 'name' | 'day'>) => ({
  detail: null,
  until: true,
  owner: 'agent' as const,
  action: null,
  prepares: null,
  approval: null,
  collects: [],
  meetings: [],
  ...input,
})

export const promotionStarter: FlowDefinition = {
  startsWith: 'request',
  anchor: 'start_date',
  planApprover: 'people_team',
  board: null,
  documents: [],
  steps: [
    step({
      key: 'proposal',
      name: 'Proposta',
      detail: 'Cargo, time, liderança e data, com o histórico da pessoa',
      day: -30,
      action: 'draft_change',
      prepares: 'A proposta a partir do pedido, dos cargos que existem e do histórico',
      approval: 'people_team',
    }),
    step({
      key: 'leadership',
      name: 'Aprovação da liderança',
      detail: 'A liderança acima de quem pediu aprova',
      day: -20,
      action: 'ask_leadership',
      prepares: 'O resumo da proposta aprovada por Gente',
      approval: 'leader',
    }),
    step({
      key: 'tell',
      name: 'Contar à pessoa',
      detail: 'A liderança conta a mudança antes do dia',
      day: -1,
      owner: 'leader',
    }),
    step({
      key: 'apply',
      name: 'Cargo, time e liderança na Colmeia',
      day: 0,
      until: false,
      action: 'apply_change',
      prepares: 'Atualiza o cadastro; o organograma e o pacote de acessos seguem o cargo novo',
    }),
    step({
      key: 'notify',
      name: 'Avisar as pessoas',
      day: 0,
      until: false,
      action: 'tell_people',
      prepares: 'Mensagem no Slack para a pessoa e para as lideranças envolvidas',
    }),
    step({
      key: 'pay',
      name: 'Novo salário',
      detail: 'O DP lança o salário novo no dia, respondendo na mensagem da Colmeia',
      day: 0,
      until: false,
      action: 'ask_pay',
      prepares:
        'O pedido ao DP com o salário atual e a faixa do cargo novo; sem mudança de salário, a etapa é pulada',
      approval: 'payroll',
    }),
  ],
}

export const promotionStarters = [{ name: 'Promoção ou mudança de cargo', definition: promotionStarter }]
