import { examplePeopleIds } from './fixtures.js'
import type { Desk, Floor, Island, SeatAssignment } from './office.js'

function island(
  floorId: string,
  label: string,
  x: number,
  y: number,
  columns: number,
  first: number,
): Island {
  const desks: Desk[] = []
  for (let row = 0; row < 2; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const number = first + row * columns + column
      desks.push({
        id: `${floorId}-desk-${number}`,
        label: String(number),
        x: x + column * 50,
        y: y + row * 36,
      })
    }
  }
  return { id: `${floorId}-island-${first}`, label, desks }
}

const fourth = 'floor-4'
const third = 'floor-3'

export const exampleFloors: Floor[] = [
  {
    id: third,
    name: '3º andar',
    width: 1040,
    height: 780,
    rooms: [
      {
        id: 'room-apiario',
        name: 'Apiário',
        capacity: 12,
        equipment: ['TV'],
        x: 20,
        y: 20,
        width: 260,
        height: 170,
      },
      { id: 'room-cera', name: 'Cera', capacity: 4, equipment: [], x: 280, y: 20, width: 150, height: 170 },
    ],
    zones: [
      { id: 'zone-3-elevators', kind: 'elevators', x: 575, y: 34, width: 108, height: 64 },
      { id: 'zone-3-restrooms', kind: 'restrooms', x: 575, y: 108, width: 108, height: 86 },
      { id: 'zone-3-kitchen', kind: 'kitchen', x: 760, y: 540, width: 260, height: 220 },
    ],
    islands: [
      island(third, 'Vendas', 60, 300, 4, 1),
      island(third, 'Pedagógico', 360, 300, 3, 9),
      island(third, 'Operações', 60, 460, 3, 15),
    ],
  },
  {
    id: fourth,
    name: '4º andar',
    width: 1040,
    height: 780,
    rooms: [
      { id: 'room-favo', name: 'Favo', capacity: 7, equipment: [], x: 20, y: 20, width: 220, height: 150 },
      {
        id: 'room-alveolo',
        name: 'Alvéolo',
        capacity: 4,
        equipment: [],
        x: 240,
        y: 20,
        width: 140,
        height: 150,
      },
      {
        id: 'room-nectar',
        name: 'Néctar',
        capacity: 5,
        equipment: [],
        x: 380,
        y: 20,
        width: 150,
        height: 150,
      },
      {
        id: 'room-jardim',
        name: 'Jardim',
        capacity: 7,
        equipment: ['TV'],
        x: 790,
        y: 20,
        width: 230,
        height: 170,
      },
    ],
    zones: [
      { id: 'zone-4-elevators', kind: 'elevators', x: 575, y: 34, width: 108, height: 64 },
      { id: 'zone-4-restrooms', kind: 'restrooms', x: 575, y: 108, width: 108, height: 86 },
      { id: 'zone-4-stairs', kind: 'stairs', x: 696, y: 34, width: 52, height: 88 },
      { id: 'zone-4-reception', kind: 'reception', x: 590, y: 228, width: 140, height: 48 },
      { id: 'zone-4-booths', kind: 'booths', x: 600, y: 330, width: 126, height: 64 },
      { id: 'zone-4-kitchen', kind: 'kitchen', x: 760, y: 540, width: 260, height: 220 },
    ],
    islands: [
      island(fourth, 'Novos Negócios', 60, 300, 5, 1),
      island(fourth, 'Dados', 360, 300, 4, 11),
      island(fourth, 'Design', 60, 460, 3, 19),
      island(fourth, 'Gente e DP', 260, 460, 3, 25),
      island(fourth, 'Atendimento', 60, 640, 5, 31),
      island(fourth, 'Engenharia', 360, 640, 4, 41),
    ],
  },
]

const seats: [string, string, number][] = [
  ['teresa', third, 20],
  ['jorge', third, 1],
  ['sofia', third, 2],
  ['tiago', third, 3],
  ['clara', third, 4],
  ['cecilia', third, 9],
  ['natalia', third, 10],
  ['hugo', third, 11],
  ['gloria', third, 15],
  ['wagner', third, 16],
  ['anajulia', third, 17],
  ['livia', fourth, 4],
  ['diego', fourth, 1],
  ['nina', fourth, 2],
  ['pedro', fourth, 3],
  ['icaro', fourth, 11],
  ['elisa', fourth, 18],
  ['debora', fourth, 19],
  ['vitor', fourth, 21],
  ['marta', fourth, 25],
  ['joana', fourth, 26],
  ['caetano', fourth, 28],
  ['otilia', fourth, 31],
  ['breno', fourth, 32],
  ['fabio', fourth, 34],
  ['igor', fourth, 41],
  ['lara', fourth, 42],
  ['mateus', fourth, 44],
  ['yasmin', fourth, 45],
  ['henrique', fourth, 48],
]

export const exampleAssignments: SeatAssignment[] = seats.map(([key, floor, desk]) => ({
  personId: examplePeopleIds[key] as string,
  deskId: `${floor}-desk-${desk}`,
}))
