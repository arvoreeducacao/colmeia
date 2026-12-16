import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from './dropdown-menu.js'

describe('DropdownMenu', () => {
  it('renders a closed trigger that announces its menu and keeps the items out until it opens', () => {
    const html = renderToStaticMarkup(
      <DropdownMenu>
        <DropdownMenuTrigger className="e-btn">Ações</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>Editar</DropdownMenuItem>
          <DropdownMenuItem tone="danger">Arquivar</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    )
    expect(html).toMatch(/aria-haspopup="menu" aria-expanded="false" data-state="closed"/)
    expect(html).not.toContain('Arquivar')
  })
})
