import type { Catalog, CatalogOptions, CleanupGroup, MergePreview, MergeRecord, UndoPreview } from './api.js'

const id = (group: string, index: number) =>
  `00000000-0000-4000-8000-000000${group}${String(index).padStart(4, '0')}`

const positions: [title: string, level: string | null, people: number, systems: number, tracks: number][] = [
  ['Analista de Conteúdo', null, 6, 4, 0],
  ['Analista CS', null, 3, 3, 0],
  ['Analista de Sucesso do Cliente', null, 8, 5, 1],
  ['Analista de Suporte Pleno', null, 4, 0, 0],
  ['Designer', 'Analista Júnior', 2, 0, 0],
  ['Designer', 'Analista Pleno', 1, 0, 0],
  ['Engenharia de Dados', null, 2, 0, 1],
  ['Coordenação de Produto', 'Liderança', 1, 2, 0],
]

export function exampleCatalog(): Catalog {
  return {
    positions: [
      ...positions.map(([title, level, people, systems, tracks], index) => ({
        id: id('0a', index),
        title,
        level,
        people,
        systems,
        tracks,
        archived: false,
      })),
      {
        id: id('0a', 90),
        title: 'Assistente de Eventos',
        level: null,
        people: 0,
        systems: 0,
        tracks: 0,
        archived: true,
      },
    ],
    seniorities: [
      { id: id('0b', 1), name: 'Júnior', people: 12, archived: false },
      { id: id('0b', 2), name: 'Pleno', people: 17, archived: false },
      { id: id('0b', 3), name: 'Sênior', people: 9, archived: false },
      { id: id('0b', 4), name: 'Trainee', people: 1, archived: true },
    ],
  }
}

export function exampleOptions(): CatalogOptions {
  const catalog = exampleCatalog()
  return {
    positions: catalog.positions.map(({ id: positionId, title, level, archived }) => ({
      id: positionId,
      title: level ? `${title} (${level})` : title,
      archived,
    })),
    seniorities: catalog.seniorities.map(({ id: seniorityId, name, archived }) => ({
      id: seniorityId,
      name,
      archived,
    })),
  }
}

export function exampleMergePreview(): MergePreview {
  const kept = id('0a', 2)
  const leaving = id('0a', 1)
  const person = (index: number, name: string, seniority: string | null = null) => ({
    id: id('0c', index),
    name,
    seniority,
  })
  return {
    key: 'example',
    members: [
      {
        id: leaving,
        title: 'Analista CS',
        level: 'Júnior',
        archived: false,
        systems: ['CRM'],
        seniorityId: id('0b', 1),
        people: [person(1, 'Caio Nogueira'), person(2, 'Lívia Sampaio', 'Pleno'), person(3, 'Rui Tavares')],
        left: 1,
      },
      {
        id: kept,
        title: 'Analista de Sucesso do Cliente',
        level: null,
        archived: false,
        systems: ['CRM', 'Metabase'],
        seniorityId: null,
        people: [4, 5, 6, 7, 8, 9, 10, 11].map((index) => person(index, `Pessoa ${index}`)),
        left: 0,
      },
    ],
    packages: [
      { from: 'none', systems: [], outcome: { gains: [], losses: [] } },
      {
        from: leaving,
        systems: ['CRM'],
        outcome: { gains: [], losses: [{ people: 8, names: ['Metabase'] }] },
      },
      {
        from: kept,
        systems: ['CRM', 'Metabase'],
        outcome: { gains: [{ people: 3, names: ['Metabase'] }], losses: [] },
      },
    ],
    tracks: [{ id: 'customer', title: 'Conhecendo o cliente', positionIds: [kept], starts: 3, stops: 8 }],
    requests: 1,
  }
}

export function exampleCleanup(): CleanupGroup[] {
  const member = (
    index: number,
    title: string,
    level: string | null,
    seniority: number | null,
    people: number,
    receiving = people,
  ) => ({
    id: id('0a', index),
    title,
    level,
    marked: true,
    seniorityId: seniority === null ? null : id('0b', seniority),
    people,
    receiving,
  })
  return [
    {
      key: 'support',
      positionId: id('0a', 3),
      title: 'Analista de Suporte',
      members: [member(3, 'Analista de Suporte Pleno', null, 2, 4, 3)],
      choice: null,
    },
    {
      key: 'sales',
      positionId: id('0a', 20),
      title: 'Analista de Vendas',
      members: [
        member(20, 'Analista de Vendas Pleno', null, 2, 6),
        member(21, 'Analista de Vendas Jr', null, 1, 2),
      ],
      choice: 'package',
    },
    {
      key: 'design',
      positionId: id('0a', 4),
      title: 'Designer',
      members: [
        member(4, 'Designer', 'Analista Júnior', 1, 2),
        member(5, 'Designer', 'Analista Pleno', 2, 1),
      ],
      choice: null,
    },
  ]
}

export function exampleMerges(): MergeRecord[] {
  return [
    {
      id: id('0d', 1),
      title: 'Analista de Sucesso do Cliente',
      members: [
        { title: 'Analista de Sucesso do Cliente', level: null },
        { title: 'Analista CS', level: null },
      ],
      people: 3,
      by: 'Teresa Brandão',
      at: '2026-12-22T14:10:00.000Z',
      undone: null,
      covered: false,
    },
    {
      id: id('0d', 2),
      title: 'Engenharia de Dados',
      members: [
        { title: 'Engenharia de Dados', level: null },
        { title: 'Engenharia de dados', level: 'Pleno' },
      ],
      people: 2,
      by: 'Teresa Brandão',
      at: '2026-12-21T14:10:00.000Z',
      undone: { by: 'Teresa Brandão', at: '2026-12-21T15:00:00.000Z' },
      covered: false,
    },
  ]
}

export function exampleUndoPreview(): UndoPreview {
  return {
    key: 'example',
    returning: [
      { id: id('0c', 1), name: 'Caio Nogueira' },
      { id: id('0c', 3), name: 'Rui Tavares' },
    ],
    staying: 1,
    separated: 1,
    access: { gains: [], losses: [{ people: 2, names: ['Metabase'] }] },
    tracks: { gains: [], losses: [] },
    keepsPackage: false,
  }
}
