import { describe, expect, it } from 'vitest'
import type { Position } from '../core/types.js'
import { flowDefinitionSchema } from '../flows/model.js'
import { arvoreTheme } from '../theme/index.js'
import {
  linkExpired,
  linkMatches,
  linkPath,
  readLink,
  sniffMediaType,
  validCpf,
  validNationalId,
  validPis,
} from './documents.js'
import { brandMark, renderLinkPage } from './page.js'
import { applyFix, missingOf, positionFor, workEmailFor } from './record.js'
import { documentReference } from './service.js'
import { admissionStarters } from './starters.js'
import { dayLabel, zonedTime } from './time.js'

const position = (id: string, title: string, level: string | null = null): Position => ({
  id,
  title,
  level,
  track: 'individual',
})

describe('admission record proposal', () => {
  it('writes the work e-mail without accents and avoids the taken ones', () => {
    expect(workEmailFor('João da Silva Araújo', 'example.com', new Set())).toBe('joao.araujo@example.com')
    expect(workEmailFor('João da Silva Araújo', 'example.com', new Set(['joao.araujo@example.com']))).toBe(
      'joao.s.araujo@example.com',
    )
    expect(workEmailFor('Bia', 'example.com', new Set(['bia@example.com']))).toBe('bia2@example.com')
  })

  it('starts the work e-mail with the social name and keeps the surnames of the legal name', () => {
    expect(workEmailFor('Gabriel da Silva Araújo', 'example.com', new Set(), 'Gabi')).toBe(
      'gabi.araujo@example.com',
    )
    expect(
      workEmailFor('Gabriel da Silva Araújo', 'example.com', new Set(['gabi.araujo@example.com']), 'Gabi'),
    ).toBe('gabi.s.araujo@example.com')
    expect(
      workEmailFor(
        'Gabriel da Silva Araújo',
        'example.com',
        new Set(['gabi.araujo@example.com', 'gabi.s.araujo@example.com']),
        'Gabi',
      ),
    ).toBe('gabi.silva@example.com')
    expect(workEmailFor('Gabriel Araújo', 'example.com', new Set(), null)).toBe('gabriel.araujo@example.com')
  })

  it('matches the position only when one title fits', () => {
    const positions = [
      position('00000000-0000-4000-8000-0000000000a1', 'Analista de Dados'),
      position('00000000-0000-4000-8000-0000000000a2', 'SDR', 'Júnior'),
      position('00000000-0000-4000-8000-0000000000a3', 'Designer'),
      position('00000000-0000-4000-8000-0000000000a4', 'Designer'),
    ]
    expect(positionFor('analista de dados', positions)).toBe('00000000-0000-4000-8000-0000000000a1')
    expect(positionFor('SDR júnior', positions)).toBe('00000000-0000-4000-8000-0000000000a2')
    expect(positionFor('Designer', positions)).toBeNull()
    expect(positionFor('Advogada', positions)).toBeNull()
  })

  it('applies an AI correction only with known ids and keeps the domain', () => {
    const record = {
      name: 'Rafael Couto',
      preferredName: null,
      teamId: null,
      leaderId: null,
      positionId: null,
      workEmail: 'rafael.couto@example.com',
      startDate: null,
    }
    const fixed = applyFix(
      record,
      {
        preferredName: 'Rafa',
        teamId: 'team-1',
        leaderId: 'invented',
        positionId: null,
        seniorityId: 'senior',
        workEmailLocalPart: 'rafael',
        startDate: null,
      },
      {
        teams: new Set(['team-1']),
        positions: new Set(),
        seniorities: new Set(['senior']),
        people: new Set(),
      },
      'example.com',
    )
    expect(fixed).toMatchObject({
      preferredName: 'Rafa',
      teamId: 'team-1',
      leaderId: null,
      seniorityId: 'senior',
      workEmail: 'rafael@example.com',
      startDate: null,
    })
    expect(missingOf(fixed)).toEqual(['a liderança', 'o cargo', 'a data de início'])
  })
})

describe('admission documents', () => {
  it('signs the link per request and version', () => {
    const requestId = '11111111-1111-4111-8111-111111111111'
    const link = linkPath('s'.repeat(32), requestId, 1)
    const parsed = readLink(link)
    expect(parsed?.requestId).toBe(requestId)
    expect(linkMatches('s'.repeat(32), requestId, 1, parsed?.token as string)).toBe(true)
    expect(linkMatches('s'.repeat(32), requestId, 2, parsed?.token as string)).toBe(false)
    expect(linkMatches('t'.repeat(32), requestId, 1, parsed?.token as string)).toBe(false)
    expect(readLink(`${requestId}.short`)).toBeNull()
    expect(readLink('../etc')).toBeNull()
  })

  it('takes only photos and PDFs by their first bytes', () => {
    expect(sniffMediaType(Buffer.from('%PDF-1.7'))).toBe('application/pdf')
    expect(sniffMediaType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffMediaType(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp')
    expect(sniffMediaType(Buffer.from('<html>'))).toBeNull()
  })

  it('keeps only numbers that pass their check digits', () => {
    expect(validCpf('529.982.247-25')).toBe('52998224725')
    expect(validCpf('529.982.247-26')).toBeNull()
    expect(validCpf('111.111.111-11')).toBeNull()
    expect(validPis('120.5444.111-1')).toBeNull()
    expect(validPis('170.33259.50-4')).toBe('17033259504')
    expect(validNationalId('12.345.678-x')).toBe('12345678X')
    expect(validNationalId('1')).toBeNull()
  })

  it('escapes what the page shows', () => {
    const html = renderLinkPage(
      {
        firstName: '<b>Rafa</b>',
        open: true,
        dueDate: '2027-01-22',
        documents: [
          {
            key: 'id_document',
            name: 'RG ou CNH',
            tier: 'personal',
            required: true,
            status: 'refused',
            issue: '<i>x</i>',
            at: null,
          },
        ],
      },
      {
        link: '11111111-1111-4111-8111-111111111111.abc',
        sent: null,
        error: 'too_large',
        timeZone: 'America/Sao_Paulo',
        theme: { ...arvoreTheme, name: '<s>Org</s>' },
      },
    )
    expect(html).not.toContain('<b>Rafa</b>')
    expect(html).not.toContain('<i>x</i>')
    expect(html).not.toContain('<s>Org</s>')
    expect(html).toContain('passou de 10 MB')
    expect(html).toContain('até sexta-feira, 22 de janeiro')
  })
})

describe('documents page brand', () => {
  const logo = (light: string | null, dark: string | null) => ({
    ...arvoreTheme,
    name: 'Acme',
    logo: { light, dark },
  })

  it('shows the name as text when no logo is saved', () => {
    expect(brandMark(logo(null, null))).toBe('<span class="brand-name">Acme</span>')
  })

  it('shows the light logo, and the dark one when the device is in dark mode', () => {
    expect(brandMark(logo('/l.png', null))).toBe('<img class="logo" src="/l.png" alt="Acme" height="28">')
    const both = brandMark(logo('/l.png', '/d.png'))
    expect(both).toContain('<source media="(prefers-color-scheme: dark)" srcset="/d.png">')
    expect(both).toContain('src="/l.png"')
    expect(brandMark(logo(null, '/d.png'))).toBe('<img class="logo" src="/d.png" alt="Acme" height="28">')
  })
})

describe('admission starters and time', () => {
  it('are valid flow definitions with known actions', () => {
    expect(admissionStarters.map((starter) => starter.name)).toEqual(['CLT', 'PJ e estágio'])
    const clt = admissionStarters[0]?.definition
    expect(clt?.steps.slice(0, 20).map((step) => step.action)).toEqual([
      'draft_record',
      'draft_email',
      'request_documents',
      'send_contract',
      'request_accounts',
      'request_equipment',
      'draft_email',
      'schedule_meetings',
      'follow_medical_exam',
      'draft_email',
      'draft_email',
      'prepare_health_plan',
      'prepare_accountant_package',
      'draft_signature',
      'brief_leader',
      'prepare_access',
      'draft_email',
      'draft_email',
      'complete_admission',
      'request_kit',
    ])
    for (const starter of admissionStarters) {
      expect(flowDefinitionSchema.safeParse(starter.definition).success).toBe(true)
      const journey = starter.definition.steps.slice(
        starter.definition.steps.findIndex((step) => step.action === 'request_kit') + 1,
      )
      expect(journey.at(-1)?.action).toBe('hand_to_probation')
      const days = journey.slice(0, -1).map((step) => step.day)
      expect(days).toEqual([...days].sort((a, b) => a - b))
      const titles = starter.definition.documents.map((document) => document.title)
      for (const step of starter.definition.steps) {
        if (
          step.action !== 'draft_email' &&
          step.action !== 'nudge_leader' &&
          step.action !== 'send_journey_message'
        )
          continue
        expect(titles.some((title) => title === step.name || title.startsWith(`${step.name} (`))).toBe(true)
      }
      const firstDay = starter.definition.documents.find(
        (document) => document.title === 'Como será o primeiro dia',
      )
      expect(firstDay?.body).toContain('{agenda_primeiro_dia}')
      expect(starter.definition.documents.every((document) => !/senha:/i.test(document.body))).toBe(true)
    }
    for (const starter of admissionStarters) {
      expect(starter.definition.steps.find((step) => step.key === 'proposal_email')?.approval).toBe('payroll')
    }
    const pj = admissionStarters[1]?.definition
    expect(
      pj?.steps.some((step) => step.key === 'medical_exam_email' || step.key === 'bank_account_email'),
    ).toBe(false)
    expect(
      clt?.steps.find((step) => step.key === 'documents')?.collects.find((d) => d.tier === 'health')?.key,
    ).toBe('medical_exam')
  })

  it('names a document in a sentence with its article', () => {
    expect(documentReference('Comprovante de endereço dos últimos 3 meses')).toBe(
      'o comprovante de endereço dos últimos 3 meses',
    )
    expect(documentReference('Carteira de trabalho digital')).toBe('a carteira de trabalho digital')
    expect(documentReference('RG ou CNH')).toBe('o RG ou CNH')
    expect(documentReference('CPF')).toBe('o CPF')
  })

  it('turns a local time into the instant of the time zone', () => {
    expect(zonedTime('2027-02-01', '09:00', 'America/Sao_Paulo').toISOString()).toBe(
      '2027-02-01T12:00:00.000Z',
    )
    expect(dayLabel('2027-02-01', 'America/Sao_Paulo')).toBe('segunda-feira, 1 de fevereiro')
  })
})

describe('admission link expiry', () => {
  const sent = '2027-01-10T12:00:00.000Z'
  const base = { sentAt: sent, remindedAt: null, linkIssuedAt: null }

  it('keeps a link open for 14 days after the last contact', () => {
    expect(linkExpired(base, new Date('2027-01-24T11:00:00.000Z'))).toBe(false)
    expect(linkExpired(base, new Date('2027-01-24T13:00:00.000Z'))).toBe(true)
  })

  it('counts from the latest reminder or new link', () => {
    expect(
      linkExpired({ ...base, remindedAt: '2027-01-20T12:00:00.000Z' }, new Date('2027-01-30T12:00:00.000Z')),
    ).toBe(false)
    expect(
      linkExpired(
        { ...base, linkIssuedAt: '2027-01-29T12:00:00.000Z' },
        new Date('2027-02-10T12:00:00.000Z'),
      ),
    ).toBe(false)
  })

  it('does not expire a link that was never sent', () => {
    expect(linkExpired({ sentAt: null, remindedAt: null }, new Date('2030-01-01T00:00:00.000Z'))).toBe(false)
  })
})
