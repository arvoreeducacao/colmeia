import { examplePeopleIds } from './fixtures.js'
import { layoutPlan, type OfficePlan, type PlanDesk, type PlanFloor, type PlanIsland } from './plan.js'

const uuid = (group: string, n: number) => `00000000-0000-4000-8000-${group}${String(n).padStart(8, '0')}`

export const exampleFloorId = (floor: number) => uuid('f000', floor)
export const exampleDeskId = (floor: number, desk: number) => uuid(`d${floor}00`, desk)
export const exampleRoomId = (floor: number, room: number) => uuid(`c${floor}00`, room)
export const exampleRoomCalendarId = (floor: number, room: number) =>
  `example-room-${floor}-${room}@resource.calendar.google.com`
const zoneId = (floor: number, zone: number) => uuid(`e${floor}00`, zone)
const islandId = (floor: number, first: number) => uuid(`b${floor}00`, first)

const seats: Record<string, [number, number]> = {
  teresa: [3, 20],
  jorge: [3, 1],
  sofia: [3, 2],
  tiago: [3, 3],
  clara: [3, 4],
  cecilia: [3, 9],
  natalia: [3, 10],
  hugo: [3, 11],
  gloria: [3, 15],
  wagner: [3, 16],
  anajulia: [3, 17],
  livia: [4, 4],
  diego: [4, 1],
  nina: [4, 2],
  pedro: [4, 3],
  icaro: [4, 11],
  elisa: [4, 18],
  debora: [4, 19],
  vitor: [4, 21],
  marta: [4, 25],
  joana: [4, 26],
  caetano: [4, 28],
  otilia: [4, 31],
  breno: [4, 32],
  fabio: [4, 34],
  igor: [4, 41],
  lara: [4, 42],
  mateus: [4, 44],
  yasmin: [4, 45],
  henrique: [4, 48],
}

const notes: Record<string, string> = {
  [exampleDeskId(3, 14)]: 'Liderança',
  [exampleDeskId(4, 30)]: 'Visitantes',
}

const seatedAt = new Map(
  Object.entries(seats).map(([key, [floor, desk]]) => [
    exampleDeskId(floor, desk),
    examplePeopleIds[key] as string,
  ]),
)

function island(
  floor: number,
  label: string,
  x: number,
  y: number,
  columns: number,
  first: number,
): PlanIsland {
  const desks: PlanDesk[] = []
  for (let row = 0; row < 2; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const number = first + row * columns + column
      const id = exampleDeskId(floor, number)
      desks.push({
        id,
        row,
        column,
        label: String(number),
        note: notes[id] ?? null,
        personId: seatedAt.get(id) ?? null,
      })
    }
  }
  return { id: islandId(floor, first), label, x, y, rows: 2, columns, headDesk: false, desks }
}

const room = (
  floor: number,
  n: number,
  name: string,
  capacity: number,
  equipment: string[],
  box: number[],
) => {
  const [x = 0, y = 0, width = 1, height = 1] = box
  return {
    id: exampleRoomId(floor, n),
    name,
    capacity,
    equipment,
    calendarId: exampleRoomCalendarId(floor, n),
    x,
    y,
    width,
    height,
  }
}

const zone = (floor: number, n: number, kind: PlanFloor['zones'][number]['kind'], box: number[]) => {
  const [x = 0, y = 0, width = 1, height = 1] = box
  return { id: zoneId(floor, n), kind, label: null, x, y, width, height }
}

export const exampleOfficePlan: OfficePlan = {
  revision: 3,
  floors: [
    {
      id: exampleFloorId(3),
      name: '3º andar',
      width: 1040,
      height: 780,
      rooms: [
        room(3, 1, 'Apiário', 12, ['TV'], [20, 20, 260, 170]),
        room(3, 2, 'Cera', 4, [], [280, 20, 150, 170]),
      ],
      zones: [
        zone(3, 1, 'elevators', [575, 34, 108, 64]),
        zone(3, 2, 'restrooms', [575, 108, 108, 86]),
        zone(3, 3, 'kitchen', [760, 540, 260, 220]),
      ],
      islands: [
        island(3, 'Vendas', 60, 300, 4, 1),
        island(3, 'Pedagógico', 360, 300, 3, 9),
        island(3, 'Operações', 60, 460, 3, 15),
      ],
    },
    {
      id: exampleFloorId(4),
      name: '4º andar',
      width: 1040,
      height: 780,
      rooms: [
        room(4, 1, 'Favo', 7, [], [20, 20, 220, 150]),
        { ...room(4, 2, 'Alvéolo', 4, [], [240, 20, 140, 150]), calendarId: null },
        room(4, 3, 'Néctar', 5, [], [380, 20, 150, 150]),
        room(4, 4, 'Jardim', 7, ['TV'], [790, 20, 230, 170]),
      ],
      zones: [
        zone(4, 1, 'elevators', [575, 34, 108, 64]),
        zone(4, 2, 'restrooms', [575, 108, 108, 86]),
        zone(4, 3, 'stairs', [696, 34, 52, 88]),
        zone(4, 4, 'reception', [590, 228, 140, 48]),
        zone(4, 5, 'booths', [600, 330, 126, 64]),
        zone(4, 6, 'kitchen', [760, 540, 260, 220]),
      ],
      islands: [
        island(4, 'Novos Negócios', 60, 300, 5, 1),
        island(4, 'Dados', 360, 300, 4, 11),
        island(4, 'Design', 60, 460, 3, 19),
        island(4, 'Gente e DP', 260, 460, 3, 25),
        island(4, 'Atendimento', 60, 640, 5, 31),
        island(4, 'Engenharia', 360, 640, 4, 41),
      ],
    },
  ],
}

const laidOut = layoutPlan(exampleOfficePlan)

export const exampleFloors = laidOut.floors
export const exampleAssignments = laidOut.assignments
