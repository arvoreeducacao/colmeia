import type { Person, PersonStatus, Position, Team } from '../core/types.js'
import type { OrgData } from './source.js'

const id = (prefix: 'a' | 'b' | 'c', n: number) =>
  `00000000-0000-4000-8000-${prefix.repeat(4)}${String(n).padStart(8, '0')}`

type Row = {
  key: string
  name: string
  title: string
  team: string
  leader: string | null
  status?: PersonStatus
  startDate?: string
  endDate?: string
  preferredName?: string
  track?: Position['track']
}

const teamRows: { key: string; name: string; parent: string | null; lead: string }[] = [
  { key: 'company', name: 'Colmeia Exemplo', parent: null, lead: 'teresa' },
  { key: 'sales', name: 'Vendas', parent: 'company', lead: 'jorge' },
  { key: 'new-business', name: 'Novos Negócios', parent: 'sales', lead: 'livia' },
  { key: 'renewals', name: 'Renovação', parent: 'sales', lead: 'sofia' },
  { key: 'technology', name: 'Tecnologia', parent: 'company', lead: 'henrique' },
  { key: 'engineering', name: 'Engenharia', parent: 'technology', lead: 'igor' },
  { key: 'design', name: 'Design', parent: 'technology', lead: 'debora' },
  { key: 'data', name: 'Dados', parent: 'technology', lead: 'icaro' },
  { key: 'operations', name: 'Operações', parent: 'company', lead: 'gloria' },
  { key: 'support', name: 'Atendimento', parent: 'operations', lead: 'otilia' },
  { key: 'logistics', name: 'Logística', parent: 'operations', lead: 'wagner' },
  { key: 'education', name: 'Pedagógico', parent: 'company', lead: 'cecilia' },
  { key: 'people', name: 'Gente e DP', parent: 'company', lead: 'marta' },
]

const personRows: Row[] = [
  {
    key: 'teresa',
    name: 'Teresa Vasconcelos',
    title: 'CEO',
    team: 'company',
    leader: null,
    track: 'leadership',
  },
  {
    key: 'jorge',
    name: 'Jorge Antunes',
    title: 'Diretor Comercial',
    team: 'sales',
    leader: 'teresa',
    track: 'leadership',
  },
  {
    key: 'livia',
    name: 'Lívia Moraes',
    title: 'Coordenadora de Vendas',
    team: 'new-business',
    leader: 'jorge',
    track: 'leadership',
  },
  { key: 'diego', name: 'Diego Farias', title: 'SDR', team: 'new-business', leader: 'livia' },
  { key: 'nina', name: 'Nina Castro', title: 'SDR', team: 'new-business', leader: 'livia' },
  { key: 'pedro', name: 'Pedro Lacerda', title: 'Closer', team: 'new-business', leader: 'livia' },
  {
    key: 'murilo',
    name: 'Murilo Dantas',
    title: 'SDR',
    team: 'new-business',
    leader: 'livia',
    status: 'candidate_hired',
    startDate: '2027-01-05',
  },
  {
    key: 'sofia',
    name: 'Sofia Rangel',
    title: 'Coordenadora de Renovação',
    team: 'renewals',
    leader: 'jorge',
    track: 'leadership',
  },
  { key: 'tiago', name: 'Tiago Duarte', title: 'Executivo de Contas', team: 'renewals', leader: 'sofia' },
  { key: 'clara', name: 'Clara Fontes', title: 'Executiva de Contas', team: 'renewals', leader: 'sofia' },
  {
    key: 'henrique',
    name: 'Henrique Bastos',
    title: 'CTO',
    team: 'technology',
    leader: 'teresa',
    track: 'leadership',
  },
  {
    key: 'igor',
    name: 'Igor Pacheco',
    title: 'Tech Lead',
    team: 'engineering',
    leader: 'henrique',
    track: 'leadership',
  },
  { key: 'lara', name: 'Lara Seixas', title: 'Engenheira de Software', team: 'engineering', leader: 'igor' },
  {
    key: 'mateus',
    name: 'Mateus Brandão',
    title: 'Engenheiro de Software',
    team: 'engineering',
    leader: 'igor',
  },
  {
    key: 'yasmin',
    name: 'Yasmin Torres',
    title: 'Engenheira de Software',
    team: 'engineering',
    leader: 'igor',
  },
  {
    key: 'debora',
    name: 'Débora Assis',
    title: 'Designer Líder',
    team: 'design',
    leader: 'henrique',
    track: 'leadership',
  },
  {
    key: 'vitor',
    name: 'Vitor Prates',
    title: 'Product Designer',
    team: 'design',
    leader: 'debora',
    preferredName: 'Vitinho',
  },
  {
    key: 'icaro',
    name: 'Ícaro Nogueira',
    title: 'Analista de Dados Sênior',
    team: 'data',
    leader: 'henrique',
    track: 'leadership',
  },
  {
    key: 'elisa',
    name: 'Elisa Cardim',
    title: 'Analista de Dados',
    team: 'data',
    leader: 'icaro',
    status: 'onboarding',
    startDate: '2026-12-21',
  },
  {
    key: 'gloria',
    name: 'Glória Sampaio',
    title: 'Diretora de Operações',
    team: 'operations',
    leader: 'teresa',
    track: 'leadership',
  },
  {
    key: 'otilia',
    name: 'Otília Ramos',
    title: 'Coordenadora de Atendimento',
    team: 'support',
    leader: 'gloria',
    track: 'leadership',
  },
  { key: 'breno', name: 'Breno Sales', title: 'Analista de Suporte', team: 'support', leader: 'otilia' },
  {
    key: 'fabio',
    name: 'Fábio Lopes',
    title: 'Analista de Suporte',
    team: 'support',
    leader: 'otilia',
    status: 'offboarded',
    endDate: '2026-11-30',
  },
  {
    key: 'wagner',
    name: 'Wagner Teles',
    title: 'Coordenador de Logística',
    team: 'logistics',
    leader: 'gloria',
    track: 'leadership',
  },
  {
    key: 'anajulia',
    name: 'Ana Júlia Freitas',
    title: 'Assistente de Logística',
    team: 'logistics',
    leader: 'wagner',
  },
  {
    key: 'cecilia',
    name: 'Cecília Moura',
    title: 'Diretora Pedagógica',
    team: 'education',
    leader: 'teresa',
    track: 'leadership',
  },
  {
    key: 'natalia',
    name: 'Natália Guedes',
    title: 'Especialista Pedagógica',
    team: 'education',
    leader: 'cecilia',
  },
  {
    key: 'hugo',
    name: 'Hugo Valença',
    title: 'Especialista Pedagógico',
    team: 'education',
    leader: 'cecilia',
    status: 'on_leave',
  },
  {
    key: 'marta',
    name: 'Marta Quintela',
    title: 'Head de Gente',
    team: 'people',
    leader: 'teresa',
    preferredName: 'Marta',
    track: 'leadership',
  },
  { key: 'joana', name: 'Joana Prates', title: 'Analista de DP', team: 'people', leader: 'marta' },
  { key: 'caetano', name: 'Caetano Ribas', title: 'Analista de Gente', team: 'people', leader: 'marta' },
]

const personIds = new Map(personRows.map((row, index) => [row.key, id('a', index + 1)]))
personIds.set('marta', '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e60')
const teamIds = new Map(teamRows.map((row, index) => [row.key, id('b', index + 1)]))
const titles = [...new Set(personRows.map((row) => row.title))]
const levels: Record<string, string> = {
  SDR: 'Júnior',
  Closer: 'Pleno',
  'Executivo de Contas': 'Pleno',
  'Executiva de Contas': 'Sênior',
  'Engenheira de Software': 'Pleno',
  'Engenheiro de Software': 'Sênior',
  'Product Designer': 'Pleno',
  'Analista de Dados': 'Júnior',
  'Analista de Suporte': 'Júnior',
  'Assistente de Logística': 'Assistente',
  'Especialista Pedagógica': 'Sênior',
  'Especialista Pedagógico': 'Pleno',
  'Analista de DP': 'Pleno',
  'Analista de Gente': 'Júnior',
}
const positionIds = new Map(titles.map((title, index) => [title, id('c', index + 1)]))

const personId = (key: string) => personIds.get(key) as string
const teamId = (key: string) => teamIds.get(key) as string

export const examplePeopleIds = Object.fromEntries(personIds) as Record<string, string>
export const exampleTeamIds = Object.fromEntries(teamIds) as Record<string, string>

export const exampleOrg: OrgData = {
  teams: teamRows.map(
    (row): Team => ({
      id: teamId(row.key),
      name: row.name,
      parentId: row.parent ? teamId(row.parent) : null,
      leadId: personId(row.lead),
    }),
  ),
  positions: titles.map(
    (title): Position => ({
      id: positionIds.get(title) as string,
      title,
      level: levels[title] ?? null,
      track: personRows.find((row) => row.title === title)?.track ?? 'individual',
    }),
  ),
  people: personRows.map(
    (row): Person => ({
      id: personId(row.key),
      name: row.name,
      preferredName: row.preferredName ?? null,
      workEmail: `${row.key}@example.com`,
      positionId: positionIds.get(row.title) as string,
      teamId: teamId(row.team),
      leaderId: row.leader ? personId(row.leader) : null,
      status: row.status ?? 'active',
      startDate: row.startDate ?? '2024-02-01',
      endDate: row.endDate ?? null,
    }),
  ),
}
