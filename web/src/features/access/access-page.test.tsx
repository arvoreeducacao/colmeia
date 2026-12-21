import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { AccessBoardView, peopleSectionId, SetupPanels, type SetupStart, showPeople } from './access-page.js'
import type { AccessBoard } from './api.js'
import { noFilter, type PeopleFilter } from './board-view.js'
import { boardExample } from './example-data.js'
import { feature } from './feature.js'
import { PackageEditor } from './package-editor.js'

const render = (board: AccessBoard = boardExample, filter: PeopleFilter = noFilter) =>
  renderToStaticMarkup(<AccessBoardView board={board} filter={filter} onChanged={() => {}} />)

const setup = (start: SetupStart, board: AccessBoard = boardExample) =>
  renderToStaticMarkup(<SetupPanels board={board} start={start} onChanged={() => {}} />)

const table = (html: string) => html.slice(html.indexOf('ac-people'))

const settled: AccessBoard = {
  ...boardExample,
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
    expect(html).toContain('<h1>Acessos</h1>')
    expect(html).toContain('href="/access"')
    expect(html).not.toContain('Sistemas e pacotes')
    expect(html).not.toContain('disabled=""')
    const employee: Session = { ...fixtureSession, roles: ['employee'] }
    expect(renderSignedIn('/access', employee, [feature])).not.toContain('href="/access"')
  })

  it('puts the leftovers first with the main action, then the grants and the missing packages', () => {
    const html = render()
    expect(html).toContain('Para fazer')
    expect(html).toContain('Tirar 4 acessos que sobraram')
    expect(html).toContain('Nina mudou de cargo, Tomás saiu')
    expect(html).toContain('Tomás: GitHub, AWS, Metabase pelo nome')
    expect(html).toContain('1 conta casou só pelo nome')
    expect(html).toContain('Nina: Backoffice')
    expect(html).toMatch(/e-btn-primary[^>]*>Já tirei os 3<\/button>/)
    expect(html).toContain('Liberar 5 acessos')
    expect(html).toContain('Otto: Google, Slack, GitHub, Metabase')
    expect(html).toMatch(/e-btn-default[^>]*>Ver quem<\/button>/)
    expect(html).toContain('Montar o pacote de 2 cargos')
    expect(html).toContain('Design tem 1 pessoa e ainda não tem pacote.')
    expect(html.indexOf('Tirar 3 acessos')).toBeLessThan(html.indexOf('Liberar 5 acessos'))
  })

  it('shows that the accounts are not read yet and the next step, without turning anything on', () => {
    const html = render({ ...boardExample, reading: [] })
    expect(html).toContain('Leitura das contas')
    expect(html).toContain('Google Workspace')
    expect(html.match(/não lida/g)).toHaveLength(23)
    expect(html).toContain('Próximo passo: ligar a leitura do Google')
    expect(html).toContain('Espera aprovação')
    expect(html).toContain('O que aparece em Tem é o que Gente marcou como liberado nesta tela.')
  })

  it('shows what each reader found, when, and the accounts nobody in Colmeia owns', () => {
    const html = render()
    expect(html).toMatch(/7 contas · lida (às|em) /)
    expect(html.match(/não lida/g)).toHaveLength(4)
    expect(html).toContain('GlitchTip')
    expect(html).toContain('O serviço de acessos não tem a credencial do App Store Connect.')
    expect(html).toContain('5 contas')
    expect(html).toContain('a última leitura falhou')
    expect(html).toContain('Contas sem pessoa na Colmeia')
    expect(html).toContain('4 da empresa')
    expect(html).toContain('6 de fora da empresa')
    expect(html).toContain('4 de serviço')
    expect(html).toContain('Ver as 4 da empresa')
    expect(html).toContain('contato@exemplo.com.br')
    expect(html).not.toContain('coordenacao@escola-um.test')
    expect(html).not.toContain('Próximo passo')
    expect(html).toContain('sem mudar nada nele')
    expect(html).not.toContain('A Colmeia ainda não lê as contas dos sistemas')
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
    const html = render(board)
    expect(html).toContain('Executando GitHub de Tomás Ribas')
    expect(html).toContain('is-running')
    expect(html).toContain('Tentar retirar AWS de Tomás Ribas de novo')
    expect(html).toContain('A plataforma recusou a chave de escrita da Colmeia.')
  })

  it('lists who left with a read account and lets the next reading clear it', () => {
    const board: AccessBoard = {
      ...settled,
      people: settled.people.map((row) =>
        row.id === 'p-tomas' ? { ...row, cells: { ...row.cells, google: 'remove' } } : row,
      ),
      leftovers: {
        taskIds: [],
        people: [{ id: 'p-tomas', name: 'Tomás Ribas', reason: 'offboarded' }],
        accounts: [{ personId: 'p-tomas', systemId: 'google', held: [] }],
      },
    }
    const html = render(board)
    expect(html).toContain('Tirar 1 acesso que sobrou')
    expect(html).toContain('Tomás: Google')
    expect(html).toContain('Ver quem')
    expect(html).not.toContain('Já tirei')
    expect(html).toContain('Some daqui quando a próxima leitura não achar mais a conta.')
  })

  it('asks for the systems first when there are none and hides the empty table', () => {
    const html = render(blank)
    expect(html).toContain('Cadastrar os sistemas da empresa')
    expect(html).toMatch(/e-btn-primary[^>]*>Cadastrar sistemas<\/button>/)
    expect(html).toContain('5 pessoas sem acesso registrado')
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
    const html = table(render())
    expect(html).toMatch(/aria-checked="true"[^>]*>A fazer/)
    expect(html).toContain('Falta dar')
    expect(html).toContain('Sobra tirar')
    expect(html).toContain('<b>Nina Arruda</b><span>foi de Atendimento para SDR</span>')
    expect(html).toContain('aria-label="Marcar CRM de Nina Arruda como liberado"')
    expect(html).toContain('aria-label="Marcar GitHub de Tomás Ribas como retirado"')
    expect(html.match(/class="ac-pill ac-task/g)).toHaveLength(8)
    expect(html).toContain('Nada registrado')
    expect(html).toContain('<span class="ac-warn">saiu em 27 de nov</span>')
    const css = readFileSync(new URL('./access.css', import.meta.url), 'utf8')
    const remove = css.slice(css.indexOf('.ac-pill.is-remove {'), css.indexOf('.ac-task {'))
    expect(remove).not.toContain('st-risk-ink')
    expect(css).not.toMatch(/color: var\(--st-(risk|warn|ok)-ink\)/)
    const failedReading = css.slice(
      css.indexOf('.ac-reading-state.is-failed {'),
      css.indexOf('.ac-reading-strays {'),
    )
    expect(failedReading).toContain('color: var(--ink-2)')
    expect(failedReading).toContain('background: var(--st-warn)')
    expect(remove).toContain('.ac-pill.is-remove svg {\n  color: var(--st-risk);')
    expect(html).not.toContain('<b>Lia Fontes</b>')
    expect(html).toContain('3 pessoas</span>')
  })

  it('filters by lane, position and system, counts and offers to clear', () => {
    const all = table(render(boardExample, { ...noFilter, lane: 'all' }))
    expect(all).toContain('<b>Lia Fontes</b>')
    expect(all).toContain('6 pessoas</span>')
    expect(all).not.toContain('Limpar filtros')
    const crm = table(render(boardExample, { ...noFilter, lane: 'all', systemId: 'crm' }))
    expect(crm).toContain('Limpar filtros')
    expect(crm).toContain('3 pessoas encontradas')
    expect(crm).not.toContain('<b>Otto Brandão</b>')
    const nobody = table(render(boardExample, { ...noFilter, query: 'zz' }))
    expect(nobody).toContain('Ninguém com esses filtros.')
    expect(nobody).toContain('<tr class="e-data-empty">')
    const none = table(render(settled, { ...noFilter, lane: 'add' }))
    expect(none).toContain('Nenhum acesso a liberar.')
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

  it('shows the people of a lane by switching the table and scrolling to it, not to its hidden title', () => {
    const scrollIntoView = vi.fn()
    const onFilter = vi.fn()
    const find = vi.fn(() => ({ scrollIntoView }))
    showPeople('remove', { ...noFilter, query: 'nina' }, onFilter, find)
    expect(onFilter).toHaveBeenCalledWith({ ...noFilter, query: 'nina', lane: 'remove' })
    expect(find).toHaveBeenCalledWith(peopleSectionId)
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect(render()).toContain(`<section class="ac-people" id="${peopleSectionId}"`)
  })

  it('keeps a long list of leftovers to one line of counts and three people', () => {
    const many = Array.from({ length: 30 }, (_, index) => ({
      id: `p-${index}`,
      name: `Pessoa ${index}`,
      reason: index < 28 ? ('offboarded' as const) : ('position_changed' as const),
    }))
    const html = render({ ...boardExample, leftovers: { ...boardExample.leftovers, people: many } })
    expect(html).toContain('28 pessoas saíram, 2 pessoas mudaram de cargo')
    expect(html).not.toContain('Pessoa saiu')
  })
})
