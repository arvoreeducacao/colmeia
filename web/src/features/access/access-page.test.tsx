import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { AccessBoardView, statusOptions } from './access-page.js'
import { noFilter, packagePositions } from './board-view.js'
import { boardExample } from './example-data.js'
import { feature } from './feature.js'
import { PackageEditor } from './package-editor.js'

const render = (view: 'people' | 'systems', board = boardExample, filter = noFilter) =>
  renderToStaticMarkup(<AccessBoardView board={board} view={view} filter={filter} onChanged={() => {}} />)

const side = (html: string) => html.slice(html.indexOf('Pacote por cargo'))

describe('access page', () => {
  it('lives in the Gente e DP menu with the view switch in the header', () => {
    const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
    const html = renderSignedIn('/access', peopleTeam, [feature])
    expect(html).toContain('<h1>Acessos</h1>')
    expect(html).toContain('href="/access"')
    expect(html).toContain('class="on" aria-pressed="true">Por pessoa</button>')
    expect(html).toContain('placeholder="Buscar pessoa"')
    const employee: Session = { ...fixtureSession, roles: ['employee'] }
    expect(renderSignedIn('/access', employee, [feature])).not.toContain('href="/access"')
  })

  it('suggests removing the leftovers in one click', () => {
    const html = render('people')
    expect(html).toContain('<b>3 acessos sobrando</b> · Nina mudou de cargo, Tomás saiu')
    expect(html).toContain('Tirar os 3')
  })

  it('draws the matrix with a state per cell and buttons for open tasks', () => {
    const html = render('people')
    expect(html).toContain('<caption class="e-visually-hidden">Acessos de cada pessoa por sistema</caption>')
    expect(html).toContain('scope="col" class="ac-sys-h"')
    expect(html).toContain('<b>Nina Arruda</b><span class="ac-warn">foi de Atendimento para SDR</span>')
    expect(html).toContain('title="Marcar CRM de Nina Arruda como liberado"')
    expect(html).toContain('title="Marcar GitHub de Tomás Ribas como retirado"')
    expect(html.match(/class="ac-cell-button"/g)).toHaveLength(8)
    expect(html).toContain('<span class="e-visually-hidden">tem</span>')
  })

  it('shows the package of the first position and the view by system', () => {
    const html = render('people')
    expect(html).toContain('Pacote por cargo')
    expect(side(html)).toContain('class="e-select-value">Atendimento</span>')
    expect(html).toContain('painéis de atendimento')
    const systems = render('systems')
    expect(systems).toContain('3 pessoas têm')
    expect(systems).toContain('<b>Vão ganhar</b> Otto Brandão')
    expect(systems).toContain('<b>Sobrando</b> Tomás Ribas')
    expect(systems).not.toContain('ac-matrix')
  })

  it('filters the matrix by position and status, counts and offers to clear', () => {
    const html = render('people')
    expect(html).toContain('class="e-select-value">Todos os cargos</span>')
    expect(html).toContain('class="e-select-value">Todas as pessoas</span>')
    expect(statusOptions(3).map((option) => option.label)).toEqual([
      'Todas as pessoas',
      'Com acesso a mudar (3)',
    ])
    expect(html).toContain('6 pessoas</span>')
    expect(html).not.toContain('Limpar filtros')
    const changing = render('people', boardExample, { ...noFilter, changing: true })
    expect(changing).toContain('Limpar filtros')
    expect(changing).toContain('3 pessoas</span>')
    expect(changing).toContain('3 pessoas encontradas')
    expect(changing).not.toContain('<b>Lia Fontes</b>')
    const nobody = render('people', boardExample, { ...noFilter, query: 'zz' })
    expect(nobody).toContain('Ninguém com esses filtros.')
    expect(nobody).not.toContain('ac-matrix')
  })

  it('hides the suggestion when nothing is left over and explains empty packages', () => {
    const html = render('people', {
      ...boardExample,
      leftovers: { taskIds: [], people: [] },
      packages: [],
      people: [],
    })
    expect(html).not.toContain('sobrando ·')
    expect(html).toContain('Este cargo ainda não tem pacote.')
    expect(html).toContain('Montar pacote')
    expect(html).toContain('Ninguém com acesso ainda.')
    const noPositions = render('people', { ...boardExample, positions: [], packages: [] })
    expect(noPositions).toContain('Nenhum cargo cadastrado ainda.')
  })

  it('offers to edit the package and lists positions without one after the others', () => {
    const html = render('people')
    expect(html).toContain('Editar pacote')
    const titles = packagePositions(boardExample).map((position) => position.title)
    expect(titles.indexOf('SDR')).toBeLessThan(titles.indexOf('Design'))
  })

  it('adds a system from the view by system', () => {
    const html = render('systems')
    expect(html).toContain('placeholder="ex.: Figma"')
    expect(html).toContain('Adicionar sistema')
    const empty = render('systems', { ...boardExample, systems: [] })
    expect(empty).toContain('Nenhum sistema cadastrado ainda.')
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
    expect(none).toContain('Adicione os sistemas em Por sistema antes de montar um pacote.')
  })
})
