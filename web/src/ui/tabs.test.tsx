import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from './card.js'
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs.js'

describe('Tabs', () => {
  const html = renderToStaticMarkup(
    <Tabs defaultValue="open">
      <TabsList aria-label="Relatos">
        <TabsTrigger value="open" count={1204}>
          Abertos
        </TabsTrigger>
        <TabsTrigger value="closed">Fechados</TabsTrigger>
      </TabsList>
      <TabsContent value="open">Lista aberta</TabsContent>
      <TabsContent value="closed">Lista fechada</TabsContent>
    </Tabs>,
  )

  it('draws a tab list with the shared tab look and the count', () => {
    expect(html).toMatch(
      /<div role="tablist" aria-orientation="horizontal" class="e-tabs" aria-label="Relatos"/,
    )
    expect(html).toMatch(/role="tab" aria-selected="true"[^>]*data-state="active"[^>]*class="e-tab"/)
    expect(html).toContain('Abertos<b class="e-num">1.204</b>')
  })

  it('shows only the panel of the active tab', () => {
    expect(html).toMatch(/role="tabpanel"[^>]*class="e-tab-panel"[^>]*>Lista aberta</)
    expect(html).not.toContain('>Lista fechada<')
  })
})

describe('Card', () => {
  it('lays out header, action, content and footer', () => {
    const html = renderToStaticMarkup(
      <Card aria-labelledby="t">
        <CardHeader>
          <CardTitle id="t">Clima do time</CardTitle>
          <CardDescription>Últimos 30 dias</CardDescription>
          <CardAction>Ver</CardAction>
        </CardHeader>
        <CardContent>Conteúdo</CardContent>
        <CardFooter>Rodapé</CardFooter>
      </Card>,
    )
    expect(html).toBe(
      '<section class="e-card" aria-labelledby="t"><header class="e-card-header"><h2 class="e-card-title" id="t">Clima do time</h2><p class="e-card-description">Últimos 30 dias</p><div class="e-card-action">Ver</div></header><div class="e-card-content">Conteúdo</div><footer class="e-card-footer">Rodapé</footer></section>',
    )
  })
})
