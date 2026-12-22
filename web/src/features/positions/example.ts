import type { Catalog, CatalogOptions } from './api.js'

const id = (group: string, index: number) =>
  `00000000-0000-4000-8000-0000000${group}${String(index).padStart(4, '0')}`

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
