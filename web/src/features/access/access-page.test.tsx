import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { AccessBoardView } from './access-page.js'
import { boardExample } from './example-data.js'
import { feature } from './feature.js'
import { PackageEditor } from './package-editor.js'

const render = (view: 'people' | 'systems', board = boardExample) =>
  renderToStaticMarkup(<AccessBoardView board={board} view={view} onChanged={() => {}} />)

describe('access page', () => {
  it('lives in the Gente e DP menu with the view switch in the header', () => {
    const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
    const html = renderSignedIn('/access', peopleTeam, [feature])
    expect(html).toContain('<h1>Acessos</h1>')
    expect(html).toContain('href="/access"')
    expect(html).toContain('class="on" aria-pressed="true">Por pessoa</button>')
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
    expect(html).toContain('aria-pressed="true">Atendimento</button>')
    expect(html).toContain('painéis de atendimento')
    const systems = render('systems')
    expect(systems).toContain('3 pessoas têm')
    expect(systems).toContain('<b>Vão ganhar</b> Otto Brandão')
    expect(systems).toContain('<b>Sobrando</b> Tomás Ribas')
    expect(systems).not.toContain('ac-matrix')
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
    expect(html.indexOf('>SDR</button>')).toBeLessThan(html.indexOf('>Design</button>'))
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
