import { exampleIds } from './example-data.js'
import type { Insider, InternalMatch, InternalMatches, TalentPoolEntry } from './schemas.js'

const days = (now: Date, count: number) => new Date(now.getTime() - count * 86_400_000).toISOString()

export function exampleInternalMatches(now: Date): InternalMatches {
  const proposedAt = days(now, 0.2)
  const matches: InternalMatch[] = [
    {
      id: 'b1000000-0000-4000-8000-000000000001',
      status: 'proposed',
      person: {
        id: 'b2000000-0000-4000-8000-000000000001',
        name: 'Marina Teles',
        position: 'Analista de Atendimento',
        team: 'Sucesso do Cliente',
        tenureMonths: 26,
      },
      leader: { id: 'b3000000-0000-4000-8000-000000000001', name: 'Renato Alves' },
      why: 'O PDI dela aponta para vendas e a última avaliação destaca a conversa com coordenação pedagógica, que é onde a vaga começa.',
      evidence: [
        { kind: 'development', text: 'Meta do PDI: conduzir a primeira conversa com escolas novas' },
        { kind: 'review', text: 'Ciclo 2026: acima do esperado; ponto forte é a conversa com coordenação' },
        { kind: 'tenure', text: '2 anos de casa' },
      ],
      message:
        'O time de Gente viu que a vaga de SDR conversa com o que você vem construindo no seu PDI. Quer uma conversa curta e reservada sobre ela? É só um convite: se não for o momento, nada muda.',
      leaderNote:
        'Queremos convidar a Marina para uma conversa reservada sobre a vaga de SDR. Antes, tem algo que a gente deveria saber?',
      aiWritten: { message: true, leaderNote: true },
      sentVia: null,
      leaderTold: false,
      decidedBy: null,
      decidedAt: null,
      proposedAt,
    },
    {
      id: 'b1000000-0000-4000-8000-000000000002',
      status: 'proposed',
      person: {
        id: 'b2000000-0000-4000-8000-000000000002',
        name: 'Rafael Duarte',
        position: 'Assistente Comercial',
        team: 'Vendas',
        tenureMonths: 15,
      },
      leader: { id: 'b3000000-0000-4000-8000-000000000002', name: 'Paula Nogueira' },
      why: 'Já apoia o time comercial na agenda de reuniões e quer assumir a prospecção, segundo o PDI.',
      evidence: [
        { kind: 'position', text: 'Assistente Comercial no time de Vendas' },
        { kind: 'development', text: 'Meta do PDI: assumir uma carteira de prospecção' },
      ],
      message:
        'A vaga de SDR parece o próximo passo do que você já faz na agenda do comercial. Topa conversar com o time de Gente sobre ela, sem compromisso?',
      leaderNote:
        'O Rafael combina com a vaga de SDR e queremos chamá-lo para conversar. Tem algo que a gente deveria saber antes?',
      aiWritten: { message: true, leaderNote: true },
      sentVia: null,
      leaderTold: false,
      decidedBy: null,
      decidedAt: null,
      proposedAt,
    },
  ]
  return { checkedAt: proposedAt, canSend: true, minTenureMonths: 12, matches }
}

export function exampleTalentPool(now: Date): TalentPoolEntry[] {
  return [
    {
      applicationId: 'b4000000-0000-4000-8000-000000000001',
      name: 'Lívia Campos',
      city: 'Belo Horizonte',
      openingTitle: 'SDR Júnior',
      stageName: 'Entrevista com a liderança',
      score: 8.5,
      summary: 'Atendeu escolas por telefone por dois anos e organizou a própria cadência de retorno.',
      kept: 'late_stage',
      at: days(now, 40),
    },
    {
      applicationId: 'b4000000-0000-4000-8000-000000000002',
      name: 'Tomás Ribeiro',
      city: 'Curitiba',
      openingTitle: 'Analista de Implantação',
      stageName: 'Entrevista com Gente',
      score: 7.5,
      summary: 'Implantou sistema de gestão em redes de ensino e treinou secretarias.',
      kept: 'late_stage',
      at: days(now, 120),
    },
    {
      applicationId: 'b4000000-0000-4000-8000-000000000003',
      name: 'Helena Siqueira',
      city: 'Recife',
      openingTitle: 'SDR Júnior',
      stageName: 'Triagem',
      score: 8,
      summary: 'Vendeu cursos livres por WhatsApp e respondeu o caso com um roteiro claro.',
      kept: 'high_score',
      at: days(now, 75),
    },
    {
      applicationId: 'b4000000-0000-4000-8000-000000000004',
      name: 'Gustavo Amaral',
      city: null,
      openingTitle: 'Executivo de Contas',
      stageName: 'Proposta',
      score: 9,
      summary: 'Cuidou de uma carteira de 40 escolas particulares e renovou contratos por três anos.',
      kept: 'late_stage',
      at: days(now, 300),
    },
  ]
}

export function exampleInsiders(now: Date): Record<string, Insider> {
  return {
    [exampleIds.ritaApplication]: {
      personId: '00000000-0000-4000-8000-000000000a01',
      name: 'Rita Moraes',
      markedBy: null,
      readAt: days(now, 1),
      reading: {
        suggestion: 'advance',
        reason: 'Dois anos de casa, experiência confirmada e avaliação acima do esperado.',
        rows: [
          {
            kind: 'tenure',
            value: '2 anos e 3 meses',
            detail: 'Desenvolvedora no time de Leitura.',
            tone: 'for',
          },
          { kind: 'probation', value: 'Confirmada', detail: 'Fechada no prazo, sem pendência.', tone: 'for' },
          {
            kind: 'review',
            value: 'Acima do esperado',
            detail: 'Ciclo do 1º semestre, com destaque em entrega e autonomia.',
            tone: 'for',
          },
          {
            kind: 'feedback',
            value: '4 no último ano',
            detail: 'Elogios em parceria com o time de produto; um pedido para documentar mais as decisões.',
            tone: 'watch',
          },
          {
            kind: 'development',
            value: 'Liderança técnica',
            detail: 'O PDI aponta para a vaga.',
            tone: 'for',
          },
          {
            kind: 'requirements',
            value: '4 de 5',
            detail: 'Falta experiência com filas e mensageria.',
            tone: 'watch',
          },
        ],
      },
    },
  }
}
