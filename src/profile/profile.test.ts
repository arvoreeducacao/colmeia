import { describe, expect, it } from 'vitest'
import type { Role, Viewer } from '../core/types.js'
import { exampleOrg, examplePeopleIds } from '../org/fixtures.js'
import { exampleProfileData } from './fixtures.js'
import { buildPeopleList, loadProfile, peopleGroup, profileSchema } from './profile.js'
import { FieldReadDenied, inMemoryProfileSource } from './source.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string
const viewer = (key: string, roles: Role[] = ['employee']): Viewer => ({ personId: id(key), roles })

async function profileOf(subject: string, as: Viewer) {
  const source = inMemoryProfileSource(exampleProfileData)
  const profile = await loadProfile({ source, viewer: as, personId: id(subject), today })
  return { profile, reads: source.reads }
}

const fieldNames = (profile: Awaited<ReturnType<typeof profileOf>>['profile']) =>
  profile?.fields.map((entry) => entry.field)
const eventTypes = (profile: Awaited<ReturnType<typeof profileOf>>['profile']) =>
  profile?.events.map((event) => event.type)

describe('buildPeopleList', () => {
  const list = buildPeopleList({ ...exampleOrg, today })

  it('splits people into active, on leave, left in the last 12 months and arriving', () => {
    expect(list.counts).toEqual({ active: 27, on_leave: 1, left: 1, arriving: 2 })
    expect(list.rows).toHaveLength(31)
  })

  it('names the position, level, team and leader of each row, sorted by name', () => {
    const lara = list.rows.find((row) => row.id === id('lara'))
    expect(lara).toMatchObject({
      positionTitle: 'Engenheira de Software',
      level: 'Pleno',
      teamName: 'Engenharia',
      leader: { id: id('igor'), name: 'Igor Pacheco', positionTitle: 'Tech Lead' },
      group: 'active',
    })
    expect(list.rows[0]?.name).toBe('Ana Júlia Freitas')
  })

  it('drops people who left more than 12 months ago', () => {
    const fabio = exampleOrg.people.find((person) => person.id === id('fabio'))
    if (!fabio) throw new Error('missing example person')
    expect(peopleGroup(fabio, today)).toBe('left')
    expect(peopleGroup({ ...fabio, endDate: '2025-12-14' }, today)).toBeNull()
    expect(peopleGroup({ ...fabio, endDate: null }, today)).toBeNull()
  })
})

describe('loadProfile', () => {
  it('answers undefined for an unknown person', async () => {
    const source = inMemoryProfileSource(exampleProfileData)
    const profile = await loadProfile({
      source,
      viewer: viewer('marta'),
      personId: '00000000-0000-4000-8000-ffff00000001',
      today,
    })
    expect(profile).toBeUndefined()
  })

  it('shows general data, the leader chain, the reports and the team size', async () => {
    const { profile } = await profileOf('igor', viewer('diego'))
    expect(profileSchema.parse(profile)).toEqual(profile)
    expect(profile?.person).toMatchObject({
      name: 'Igor Pacheco',
      positionTitle: 'Tech Lead',
      teamName: 'Engenharia',
    })
    expect(profile?.chain.map((link) => link.name)).toEqual(['Henrique Bastos', 'Teresa Vasconcelos'])
    expect(profile?.leader?.name).toBe('Henrique Bastos')
    expect(profile?.reports.map((report) => report.name)).toEqual([
      'Lara Seixas',
      'Mateus Brandão',
      'Yasmin Torres',
    ])
    expect(profile?.teamSize).toBe(3)
    expect(profile?.relation).toBe('other')
  })

  it('counts the whole team below a leader and leaves out who left', async () => {
    const { profile } = await profileOf('gloria', viewer('diego'))
    expect(profile?.reports.map((report) => report.name)).toEqual(['Otília Ramos', 'Wagner Teles'])
    expect(profile?.teamSize).toBe(4)
  })

  it('gives a colleague only general history and no sensitive field', async () => {
    const { profile, reads } = await profileOf('lara', viewer('diego'))
    expect(fieldNames(profile)).toEqual([])
    expect(eventTypes(profile)?.sort()).toEqual([
      'access_granted',
      'admission_completed',
      'hired',
      'position_changed',
      'time_off_approved',
    ])
    expect(profile?.events.every((event) => event.tier === 'general')).toBe(true)
    expect(reads).toEqual([])
  })

  it('gives the leaders above the development history, but no personal field', async () => {
    for (const leader of ['igor', 'henrique', 'teresa']) {
      const { profile, reads } = await profileOf('lara', viewer(leader))
      expect(profile?.relation).toBe('leader')
      expect(eventTypes(profile)).toContain('one_on_one_held')
      expect(eventTypes(profile)).toContain('feedback_given')
      expect(eventTypes(profile)).not.toContain('salary_changed')
      expect(fieldNames(profile)).toEqual([])
      expect(reads).toEqual([])
    }
  })

  it('gives the people team personal fields and development history, but not pay or health', async () => {
    const { profile, reads } = await profileOf('hugo', viewer('marta', ['employee', 'people_team']))
    expect(fieldNames(profile)).toEqual(['phone', 'birth_date', 'address', 'emergency_contact'])
    expect(profile?.fields.find((entry) => entry.field === 'address')?.value).toBeNull()
    expect(eventTypes(profile)).toContain('feedback_given')
    expect(eventTypes(profile)).not.toContain('leave_started')
    expect(reads.map((read) => read.field)).toEqual(['phone', 'birth_date', 'address', 'emergency_contact'])
    expect(reads.every((read) => read.purpose === 'person_page' && read.viewerId === id('marta'))).toBe(true)
  })

  it('gives payroll pay and health, but not development history', async () => {
    const { profile } = await profileOf('hugo', viewer('joana', ['employee', 'payroll']))
    expect(fieldNames(profile)).toContain('salary')
    expect(profile?.fields.find((entry) => entry.field === 'salary')?.value).toBe('R$ 8.200,00')
    expect(eventTypes(profile)).toContain('leave_started')
    expect(eventTypes(profile)).not.toContain('feedback_given')
  })

  it('gives the person everything about themselves', async () => {
    const { profile } = await profileOf('lara', viewer('lara'))
    expect(profile?.relation).toBe('self')
    expect(fieldNames(profile)).toEqual(['phone', 'birth_date', 'address', 'emergency_contact', 'salary'])
    expect(eventTypes(profile)).toContain('salary_changed')
    expect(eventTypes(profile)).toContain('feedback_given')
  })

  it('lists history newest first', async () => {
    const { profile } = await profileOf('lara', viewer('lara'))
    const dates = profile?.events.map((event) => event.occurredAt) ?? []
    expect(dates).toEqual([...dates].sort().reverse())
  })

  it('marks a person who has not started yet as arriving', async () => {
    const { profile } = await profileOf('elisa', viewer('marta'))
    expect(profile?.person.arriving).toBe(true)
  })
})

describe('inMemoryProfileSource', () => {
  it('refuses to read a field the policy does not allow', async () => {
    const source = inMemoryProfileSource(exampleProfileData)
    await expect(
      source.readField(viewer('diego'), id('lara'), 'salary', 'person_page'),
    ).rejects.toBeInstanceOf(FieldReadDenied)
    await expect(
      source.readField(viewer('lara'), id('lara'), 'shoe_size', 'person_page'),
    ).rejects.toBeInstanceOf(FieldReadDenied)
    expect(source.reads).toEqual([])
  })
})
