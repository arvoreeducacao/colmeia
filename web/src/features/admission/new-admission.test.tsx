import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { startDirectAdmission } from './api.js'
import type { Directory } from './directory.js'
import { leaderOptions, NewAdmissionForm, problemsOf } from './new-admission.js'

const directory: Directory = {
  people: [
    { id: 'p2', name: 'Vera Lima', teamId: 't1' },
    { id: 'p1', name: 'Caio Rocha', teamId: null },
  ],
  teams: [{ id: 't1', name: 'Dados' }],
  positions: [],
}

const filled = {
  name: 'Bianca Prado',
  email: 'bianca@example.org',
  phone: '',
  title: 'Analista de Dados',
  contract: 'clt' as const,
  leaderId: 'p2',
}

describe('the new admission form', () => {
  it('asks for every field but the phone', () => {
    expect(problemsOf(filled)).toEqual([])
    expect(
      problemsOf({ ...filled, name: ' ', email: 'bianca', phone: '1234', contract: null, leaderId: null }),
    ).toEqual(['name', 'email', 'phone', 'contract', 'leaderId'])
  })

  it('lists the leaders by name with their team so the search finds both', () => {
    expect(leaderOptions(directory)).toEqual([
      { value: 'p1', label: 'Caio Rocha' },
      { value: 'p2', label: 'Vera Lima · Dados' },
    ])
  })

  it('shows the fields and what happens next', () => {
    const html = renderToStaticMarkup(
      <NewAdmissionForm
        directory={directory}
        start={async () => ({ requestId: 'r1' })}
        onStarted={() => {}}
        onCancel={() => {}}
      />,
    )
    for (const label of [
      'Nome completo',
      'E-mail pessoal',
      'Celular (opcional)',
      'Cargo',
      'Contratação',
      'Liderança',
    ]) {
      expect(html).toContain(label)
    }
    expect(html).toContain('A IA propõe o cadastro para Gente aprovar e depois pede os documentos à pessoa.')
    expect(html).toContain('Começar admissão')
  })

  it('posts the admission to the server', async () => {
    const calls: { url: string; body: unknown }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) })
      return new Response(JSON.stringify({ requestId: 'r1' }), { status: 201 })
    }) as unknown as typeof fetch
    expect(await startDirectAdmission({ ...filled, phone: null }, fetcher)).toEqual({ requestId: 'r1' })
    expect(calls).toEqual([{ url: '/api/admission/direct', body: { ...filled, phone: null } }])
  })
})
