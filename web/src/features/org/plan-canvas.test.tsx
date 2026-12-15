import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import type { OfficePlan } from '../../../../src/org/plan.js'
import { type CanvasActions, type EditorSelection, PlanCanvas } from './plan-canvas.js'
import { editorFloor, removeDesk } from './plan-edit.js'

const nothing = () => undefined
const actions: CanvasActions = {
  select: nothing,
  beginMove: nothing,
  move: nothing,
  swapDesks: nothing,
  shiftDesk: nothing,
  assign: nothing,
  addDesk: nothing,
  release: nothing,
  remove: nothing,
  duplicate: nothing,
  grow: nothing,
  rename: nothing,
}

function canvas(selection: EditorSelection, plan: OfficePlan = exampleOfficePlan, preview = false): string {
  const floor = plan.floors[1]
  if (!floor) throw new Error('example plan needs the fourth floor')
  const map = editorFloor(floor, new Map(), '?')
  if (!map) throw new Error('fourth floor did not lay out')
  return renderToStaticMarkup(
    <PlanCanvas plan={floor} floor={map} selection={selection} preview={preview} actions={actions} />,
  )
}

const sales = exampleOfficePlan.floors[1]?.islands[0]?.id as string

describe('plan canvas', () => {
  it('shows the island tools beside the selected island', () => {
    const html = canvas({ kind: 'island', id: sales })
    expect(html).toContain('role="toolbar" aria-label="Ações da ilha"')
    for (const label of [
      'Renomear',
      'Duplicar ilha',
      'Adicionar fileira',
      'Adicionar coluna',
      'Excluir ilha',
    ]) {
      expect(html).toContain(`aria-label="${label}"`)
    }
  })

  it('offers a new desk on each empty cell of the selected island', () => {
    const html = canvas({ kind: 'island', id: sales }, removeDesk(exampleOfficePlan, exampleDeskId(4, 3)))
    expect(html.match(/aria-label="Adicionar mesa aqui"/g)).toHaveLength(1)
    expect(canvas({ kind: 'floor' }, removeDesk(exampleOfficePlan, exampleDeskId(4, 3)))).not.toContain(
      'Adicionar mesa aqui',
    )
  })

  it('marks every desk as a drop place and gives the selected desk its own tools', () => {
    const html = canvas({ kind: 'desk', id: exampleDeskId(4, 2) })
    expect(html).toContain(`data-desk-id="${exampleDeskId(4, 2)}"`)
    expect(html).toContain('aria-label="Ações da mesa"')
    expect(html).toContain('aria-label="Excluir mesa"')
  })

  it('shows the plain map in preview, without edit handles', () => {
    const html = canvas({ kind: 'island', id: sales }, exampleOfficePlan, true)
    expect(html).not.toContain('plan-edit-target')
    expect(html).not.toContain('role="toolbar"')
    expect(html).toContain('Novos Negócios')
  })
})
