import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { exampleIds } from './api/example-data.js'
import { exampleInsiders } from './api/example-internal.js'
import { createMockRecruitingClient } from './api/mock.js'
import type { Insider } from './api/schemas.js'
import { InsiderBadge, InsiderJourney, MarkInsider } from './insider.js'
import { messages } from './messages.js'

const now = new Date(2026, 11, 15, 15, 0)
const rita = exampleInsiders(now)[exampleIds.ritaApplication] as Insider
const text = messages.insider

describe('insider application', () => {
  it('shows the journey reading with every row and its tone', () => {
    const html = renderToStaticMarkup(<InsiderJourney insider={rita} />)
    expect(html).toContain(text.title)
    expect(html).toContain(text.lead)
    for (const label of Object.values(text.kinds)) expect(html).toContain(label)
    expect(html).toContain('2 anos e 3 meses')
    expect(html).toContain(text.tone.for)
    expect(html).toContain(text.tone.watch)
    expect(html).not.toContain('Marcada como da casa')
  })

  it('says who marked the person and when the reading has no rows', () => {
    const html = renderToStaticMarkup(
      <InsiderJourney insider={{ ...rita, markedBy: 'Thaliny', reading: null }} />,
    )
    expect(html).toContain('Marcada como da casa por Thaliny.')
    expect(html).toContain(text.noReading)
  })

  it('shows the badge only for an insider', () => {
    expect(renderToStaticMarkup(<InsiderBadge insider={rita} />)).toContain(text.badge)
    expect(renderToStaticMarkup(<InsiderBadge insider={null} />)).toBe('')
  })

  it('offers to mark an outside application in one line', () => {
    const html = renderToStaticMarkup(
      <MarkInsider applicationId={exampleIds.liviaApplication} onMarked={() => {}} />,
    )
    expect(html).toContain(text.mark.question)
    expect(html).toContain(text.mark.submit)
    expect(html).not.toContain(text.mark.hint)
  })

  it('reads and marks insiders in the example client', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    expect((await client.getApplicationInsider(exampleIds.ritaApplication))?.name).toBe('Rita Moraes')
    expect(await client.getApplicationInsider(exampleIds.marinaApplication)).toBeNull()
    const marked = await client.markApplicationInsider(exampleIds.marinaApplication, 'person-1')
    expect(marked?.personId).toBe('person-1')
    expect((await client.getApplicationInsider(exampleIds.marinaApplication))?.markedBy).toBe(
      marked?.markedBy,
    )
  })
})
