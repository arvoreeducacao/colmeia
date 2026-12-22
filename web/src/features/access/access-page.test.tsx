import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { AccessBoardView, peopleSectionId, SetupPanels, type SetupStart, showPeople } from './access-page.js'
import type { AccessBoard } from './api.js'
import { noFilter, type PeopleFilter } from './board-view.js'
import { boardExample, boardWithLeavers } from './example-data.js'
import { feature } from './feature.js'
import { PackageEditor } from './package-editor.js'

const render = (board: AccessBoard = boardWithLeavers, filter: PeopleFilter = noFilter) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <AccessBoardView board={board} filter={filter} onChanged={() => {}} />
    </MemoryRouter>,
  )

const setup = (start: SetupStart, board: AccessBoard = boardExample) =>
  renderToStaticMarkup(<SetupPanels board={board} start={start} onChanged={() => {}} />)

const table = (html: string) => html.slice(html.indexOf('ac-people'))

const settled: AccessBoard = {
  ...boardExample,
  unregistered: [],
  leftovers: { taskIds: [], people: [], accounts: [] },
  pendingGrants: 0,
  people: boardExample.people.map((row) => ({
    ...row,
    cells: Object.fromEntries(
      Object.entries(row.cells).map(([id, cell]) => [
        id,
        cell === 'add' ? 'has' : cell === 'remove' ? 'none' : cell,
      ]),
    ),
    tasks: {},
  })),
}

const blank: AccessBoard = {
  ...settled,
  systems: [],
  packages: [],
  people: settled.people.map((row) => ({ ...row, cells: {}, tasks: {} })),
}

describe('access page', () => {
  it('lives in the Gente e DP menu with systems and packages behind one button', () => {
    const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
    const html = renderSignedIn('/access', peopleTeam, [feature])
    expect(html).toContain('<h1 class="e-visually-hidden">Acessos</h1>')
    expect(html).toContain('href="/access"')
    expect(html).not.toContain('Sistemas e pacotes')
    expect(html).not.toContain('disabled=""')
    const employee: Session = { ...fixtureSession, roles: ['employee'] }
    expect(renderSignedIn('/access', employee, [feature])).not.toContain('href="/access"')
  })

  it('adds a system and shows who holds each one', () => {
    const html = setup({ tab: 'systems' })
    expect(html).toContain('Nome do sistema')
    expect(html).toContain('placeholder="ex.: Figma"')
    expect(html).toContain('Adicionar sistema')
    expect(html).toContain('3 pessoas têm')
    expect(setup({ tab: 'systems' }, blank)).toContain('Nenhum sistema cadastrado ainda.')
  })

  it('shows the package of a position and opens the editor on the one to build', () => {
    const html = setup({ tab: 'packages' })
    expect(html).toContain('class="e-select-value">Atendimento</span>')
    expect(html).toContain('painéis de atendimento')
    expect(html).toContain('Editar pacote')
    const design = setup({ tab: 'packages', positionId: 'position-design', editing: true })
    expect(design).toContain('Pacote de Design')
    expect(design).toContain('Salvar pacote')
    const eng = setup({ tab: 'packages', positionId: 'position-eng' })
    expect(eng).toContain('Este cargo ainda não tem pacote.')
    expect(eng).toContain('Montar pacote')
    expect(setup({ tab: 'packages' }, { ...boardExample, positions: [], packages: [] })).toContain(
      'Nenhum cargo cadastrado ainda.',
    )
  })

  it('edits a package with a checkbox per system and the scope of the checked ones', () => {
    const position = boardExample.positions.find((item) => item.title === 'SDR')
    if (!position) throw new Error('missing SDR')
    const html = renderToStaticMarkup(
      <PackageEditor board={boardExample} position={position} onSaved={() => {}} onCancel={() => {}} />,
    )
    expect(html).toContain('Pacote de SDR')
    expect(html.match(/role="checkbox"/g)).toHaveLength(boardExample.systems.length)
    expect(html.match(/aria-checked="true"/g)).toHaveLength(3)
    expect(html).toContain('aria-label="O que Google libera"')
    expect(html).toContain('value="e-mail e agenda"')
    expect(html).toContain('Salvar pacote')
    const none = renderToStaticMarkup(
      <PackageEditor
        board={{ ...boardExample, systems: [] }}
        position={position}
        onSaved={() => {}}
        onCancel={() => {}}
      />,
    )
    expect(none).toContain('Adicione os sistemas antes de montar um pacote.')
  })

  it('opens on one decision: who left and still has access, with one main action', () => {
    const html = render()
    expect(html).toContain('3 pessoas saíram e ainda têm 4 acessos')
    expect(html).toContain(
      '3 acessos casaram pelo e-mail de trabalho. A Colmeia remove só a conta com esse e-mail.',
    )
    expect(html).toContain('1 acesso casou só pelo nome. Confira se é da mesma pessoa antes de remover.')
    expect(html).toMatch(/e-btn-primary[^>]*>Revisar e remover<\/button>/)
    expect(html.match(/e-btn-primary/g)).toHaveLength(1)
    expect(html).toMatch(/Renata Albuquerque<\/th><td[^>]*>14 de dez/)
    expect(html).toContain('CRM, Google')
    expect(html).toContain('9 de nov de 2025')
    expect(html).toContain('Só pelo nome')
    expect(html.indexOf('Renata Albuquerque')).toBeLessThan(html.indexOf('Tomás Ribas'))
    expect(html).not.toContain('ac-people')
    expect(html).toContain('Tirar 7 acessos que sobraram')
    expect(html).toMatch(/e-btn-default[^>]*>Já tirei os 3<\/button>/)
  })

  it('keeps the other work below, smaller, and the reading in one line with a link to the systems', () => {
    const html = render()
    expect(html).toContain('Também para fazer')
    expect(html).toContain('Liberar 5 acessos')
    expect(html).toContain('Montar o pacote de 2 cargos')
    expect(html).toMatch(/e-btn-default[^>]*>Ver quem<\/button>/)
    expect(html.indexOf('Revisar e remover')).toBeLessThan(html.indexOf('Liberar 5 acessos'))
    expect(html).toMatch(/\d+ de \d+ sistemas lidos às \d\d:\d\d, \d+ com problema/)
    expect(html).toContain('href="/access/systems"')
    expect(html).toContain('Ver sistemas')
    expect(html).not.toContain('Contas sem pessoa na Colmeia')
  })

  it('reviews every leftover account with how it matched and removes only the ones by e-mail', () => {
    const html = render(boardWithLeavers, { ...noFilter, lane: 'remove' })
    expect(html).toContain('Quem saiu com acesso')
    expect(html).toMatch(/e-btn-primary[^>]*>Remover os 3 pelo e-mail<\/button>/)
    expect(html).toContain('renata.albuquerque@exemplo.com.br')
    expect(html).toContain('tomas.r@mail.test')
    expect(html).toContain('Some daqui quando a próxima leitura não achar mais a conta.')
    expect(html).toContain('ac-people')
  })

  it('shows a running task with a spinner and a failed task with its reason', () => {
    const board: AccessBoard = {
      ...boardExample,
      people: boardExample.people.map((row) =>
        row.id === 'p-tomas'
          ? {
              ...row,
              taskStates: {
                github: { state: 'running', error: null },
                aws: { state: 'error', error: 'A plataforma recusou a chave de escrita da Colmeia.' },
              },
            }
          : row,
      ),
    }
    const html = render(board, { ...noFilter, lane: 'remove' })
    expect(html).toContain('Executando GitHub de Tomás Ribas')
    expect(html).toContain('is-running')
    expect(html).toContain('Tentar retirar AWS de Tomás Ribas de novo')
    expect(html).toContain('A plataforma recusou a chave de escrita da Colmeia.')
  })

  it('falls back to the to-do list when nobody who left still holds a read account', () => {
    const html = render({ ...boardExample, leftovers: { ...boardExample.leftovers, accounts: [] } })
    expect(html).not.toContain('Revisar e remover')
    expect(html).toContain('Para fazer')
    expect(html).toContain('Tirar 3 acessos que sobraram')
    expect(html).toMatch(/e-btn-primary[^>]*>Já tirei os 3<\/button>/)
  })

  it('asks for the systems first when there are none', () => {
    const html = render(blank)
    expect(html).toContain('Cadastrar os sistemas da empresa')
    expect(html).toMatch(/e-btn-primary[^>]*>Cadastrar sistemas<\/button>/)
    expect(html).not.toContain('Montar o pacote')
    expect(html).not.toContain('ac-people')
  })

  it('says when there is nothing to do', () => {
    const complete = {
      ...settled,
      packages: settled.positions.map((position) => ({
        positionId: position.id,
        items: [{ systemId: 'google', scope: null }],
      })),
    }
    const html = render(complete)
    expect(html).toContain('Nada para fazer agora')
    expect(html).not.toContain('e-btn-primary')
  })

  it('lists what each person has, what is missing and what is left over, with a button per task', () => {
    const html = table(render(boardExample, { ...noFilter, lane: 'todo' }))
    expect(html).toMatch(/aria-checked="true"[^>]*>A fazer/)
    expect(html).toContain('<b>Nina Arruda</b><span>foi de Atendimento para SDR</span>')
    expect(html).toContain('aria-label="Marcar CRM de Nina Arruda como liberado"')
    expect(html).toContain('aria-label="Marcar GitHub de Tomás Ribas como retirado"')
    expect(html.match(/class="ac-pill ac-task/g)).toHaveLength(8)
    expect(html).toContain('<span class="ac-warn">saiu em 27 de nov</span>')
    const css = readFileSync(new URL('./access.css', import.meta.url), 'utf8')
    const remove = css.slice(css.indexOf('.ac-pill.is-remove {'), css.indexOf('.ac-task {'))
    expect(remove).not.toContain('st-risk-ink')
    expect(css).not.toMatch(/color: var\(--st-(risk|warn|ok)-ink\)/)
    expect(remove).toContain('.ac-pill.is-remove svg {\n  color: var(--st-risk);')
    expect(html).not.toContain('<b>Lia Fontes</b>')
  })

  it('filters by lane, position and system, counts and offers to clear', () => {
    const all = table(render(boardExample, { ...noFilter, lane: 'all' }))
    expect(all).toContain('<b>Lia Fontes</b>')
    expect(all).toContain('6 pessoas</span>')
    expect(all).not.toContain('Limpar filtros')
    const crm = table(render(boardExample, { ...noFilter, lane: 'all', systemId: 'crm' }))
    expect(crm).toContain('Limpar filtros')
    expect(crm).not.toContain('<b>Otto Brandão</b>')
    const nobody = table(render(boardExample, { ...noFilter, lane: 'add', query: 'zz' }))
    expect(nobody).toContain('Ninguém com esses filtros.')
    const none = table(render(settled, { ...noFilter, lane: 'add' }))
    expect(none).toContain('Nenhum acesso a liberar.')
  })

  it('switches to a lane from the to-do list and scrolls to the people table', () => {
    const scrollIntoView = vi.fn()
    const onFilter = vi.fn()
    const find = vi.fn(() => ({ scrollIntoView }))
    showPeople('add', { ...noFilter, query: 'nina' }, onFilter, find)
    expect(onFilter).toHaveBeenCalledWith({ ...noFilter, query: 'nina', lane: 'add' })
    expect(find).toHaveBeenCalledWith(peopleSectionId)
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect(render(boardExample, { ...noFilter, lane: 'add' })).toContain(
      `<section class="ac-people" id="${peopleSectionId}"`,
    )
  })

  it('opens the Sistemas page from the menu', () => {
    const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
    const html = renderSignedIn('/access/systems', peopleTeam, [feature])
    expect(html).toContain('<h1 class="e-visually-hidden">Sistemas</h1>')
    expect(html).toContain('href="/access/systems"')
    expect(html).toContain('Ler agora')
  })
})
