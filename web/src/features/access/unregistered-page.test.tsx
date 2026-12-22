import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { todos } from './board-view.js'
import { boardExample } from './example-data.js'
import { registrationProblems, UnregisteredView } from './unregistered-page.js'

const render = (entry = '/access/unregistered', board = boardExample) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[entry]}>
      <UnregisteredView board={board} onChanged={() => {}} />
    </MemoryRouter>,
  )

describe('people without a record', () => {
  it('shows who still needs a record, and the external ones apart', () => {
    const open = render()
    expect(open).toContain('Caio Mendes')
    expect(open).not.toContain('Yuri Sales')
    expect(open).toContain('Cadastrar Caio Mendes')
    const outside = render('/access/unregistered?filter=outside')
    expect(outside).toContain('Yuri Sales')
    expect(outside).toContain('Voltar para a lista')
    expect(outside).not.toContain('Caio Mendes')
  })

  it('says so when nobody is missing', () => {
    expect(render('/access/unregistered', { ...boardExample, unregistered: [] })).toContain(
      'Todo mundo com conta tem cadastro.',
    )
  })

  it('asks for it on Acessos only while someone is missing', () => {
    expect(todos(boardExample).find((todo) => todo.kind === 'unregistered')).toEqual({
      kind: 'unregistered',
      count: 2,
    })
    const settled = boardExample.unregistered.map((item) => ({ ...item, outside: true }))
    expect(todos({ ...boardExample, unregistered: settled }).map((todo) => todo.kind)).not.toContain(
      'unregistered',
    )
  })

  it('needs full name, position, area and start date, and takes the leader as optional', () => {
    const empty = {
      name: 'Caio',
      positionId: null,
      seniorityId: null,
      teamId: null,
      leaderId: null,
      startDate: null,
    }
    expect(registrationProblems(empty)).toEqual(['name', 'positionId', 'teamId', 'startDate'])
    expect(
      registrationProblems({
        name: 'Caio Mendes',
        positionId: 'p',
        seniorityId: null,
        teamId: 't',
        leaderId: null,
        startDate: '2026-12-08',
      }),
    ).toEqual([])
  })
})
