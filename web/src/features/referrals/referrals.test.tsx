import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { ApiError } from '../../api/fetch-json.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { buildNav, navItems } from '../../shell/nav.js'
import { referralToken } from '../careers/referral-invitation.js'
import { ApplicationReferralView } from './application-referral.js'
import { exampleFunnel, exampleReferrals } from './example.js'
import { feature } from './feature.js'
import { failureOf, MyReferralsView, stateLine, summaryOf, validateReferral } from './my-referrals-page.js'
import { ReferralFunnelView, totalsOf } from './referral-funnel.js'

const data = exampleReferrals()
const byName = (name: string) => {
  const found = data.referrals.find((referral) => referral.name === name)
  if (!found) throw new Error(`no example referral named ${name}`)
  return found
}

describe('my referrals', () => {
  it('shows only the step and the date where the person stopped, never a reason', () => {
    expect(stateLine(byName('Renato Alves'))).toBe('Parou na etapa prova de IA em 20/nov')
    expect(stateLine(byName('Ana Ribeiro'))).toBe('Na etapa dinâmica com Gente')
    expect(stateLine(byName('Diego Martins'))).toBe('Ainda não se candidatou')
    expect(stateLine(byName('Luiza Prado'))).toBe('Contratação em 4/nov')
  })

  it('counts the people still in the process', () => {
    expect(summaryOf(data.referrals)).toEqual({
      active: '2 pessoas em andamento',
      total: ', 4 indicações no total.',
    })
    expect(summaryOf([])).toEqual({
      active: 'Nenhuma pessoa em andamento',
      total: ', nenhuma indicação ainda.',
    })
  })

  it('lists the referrals in two groups, the open openings and the feedback line', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MyReferralsView data={data} onResent={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Em andamento')
    expect(html).toContain('Encerradas')
    expect(html).toContain('Reenviar o link')
    expect(html).toContain('A pessoa recebeu um retorno da Colmeia.')
    expect(html).toContain('/me/referrals/new?opening=o-eng')
    expect(html).toContain('Etapa 4 de 6')
  })

  it('shows the empty state with the way to refer', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MyReferralsView data={{ referrals: [], openings: data.openings }} onResent={() => {}} />
      </MemoryRouter>,
    )
    expect(html).toContain('Você ainda não indicou ninguém')
    expect(html.match(/href="\/me\/referrals\/new"/g)).toHaveLength(1)
  })

  it('checks the form and explains each refusal', () => {
    expect(validateReferral({ openingId: '', name: 'A', email: 'x', linkedinUrl: null, note: null })).toEqual(
      {
        openingId: 'Escolha a vaga.',
        name: 'Escreva o nome da pessoa.',
        email: 'Escreva um e-mail válido.',
      },
    )
    expect(failureOf(new ApiError(409, '/x'))).toBe('Essa pessoa já foi indicada para esta vaga.')
    expect(failureOf(new ApiError(400, '/x'))).toBe('Confira o e-mail: ele é o seu.')
    expect(failureOf(new Error('boom'))).toBe('Não deu para mandar o link. Tente de novo.')
  })

  it('puts Indicações in the Eu menu for everyone', () => {
    const nav = buildNav([feature], { ...fixtureSession, roles: [] })
    expect(navItems(nav).map((item) => item.label)).toContain('Indicações')
  })
})

describe('referrals for the people team', () => {
  it('sums the referrals of the open openings', () => {
    expect(totalsOf(exampleFunnel())).toEqual({ referrals: 19, applied: 15, passedScreening: 8, hired: 1 })
    const html = renderToStaticMarkup(<ReferralFunnelView openings={exampleFunnel()} />)
    expect(html).toContain('Chegaram à entrevista')
    expect(html).toContain('SDR Júnior')
    expect(renderToStaticMarkup(<ReferralFunnelView openings={[]} />)).toContain('Nenhuma indicação')
  })

  it('shows who referred and why on the application, with a safe link', () => {
    const html = renderToStaticMarkup(
      <ApplicationReferralView
        referral={{
          referrerName: 'Caio Ferraz',
          note: 'Trabalhamos juntos.',
          linkedinUrl: 'javascript:alert(1)',
        }}
      />,
    )
    expect(html).toContain('Indicação de Caio Ferraz')
    expect(html).not.toContain('javascript:')
  })
})

describe('the referral link on the careers page', () => {
  const memory = () => {
    const values = new Map<string, string>()
    return {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => void values.set(key, value),
    }
  }

  it('remembers the token from the link until the person applies', () => {
    const store = memory()
    const token = 'a'.repeat(32)
    expect(referralToken('sdr', `?ref=${token}`, store)).toBe(token)
    expect(referralToken('sdr', '', store)).toBe(token)
    expect(referralToken('other', '', store)).toBeNull()
    expect(referralToken('sdr', '?ref=<script>', memory())).toBeNull()
  })
})
