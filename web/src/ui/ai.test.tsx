import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { AiMark, AiTag, AiWork, elapsedSeconds, RollNumber, StreamText, wordsOf, wordsShown } from './ai.js'

describe('AiMark', () => {
  it('rests as a hidden written line that ends in a dot', () => {
    const idle = renderToStaticMarkup(<AiMark />)
    expect(idle).toContain('class="e-ai-mark"')
    expect(idle).toContain('aria-hidden="true"')
    expect(idle).toContain('class="e-ai-tip"')
    expect(idle).not.toContain('e-ai-writing')
  })

  it('keeps writing while the agent works', () => {
    const working = renderToStaticMarkup(<AiMark state="working" size="lg" className="x" />)
    expect(working).toContain('class="e-ai-mark is-lg is-working x"')
    expect(working).toContain('class="e-ai-writing"')
  })

  it('taps its dot while the agent waits for the person', () => {
    const asking = renderToStaticMarkup(<AiMark state="asking" />)
    expect(asking).toContain('class="e-ai-mark is-asking"')
    expect(asking).toContain('class="e-ai-tip"')
  })
})

describe('elapsedSeconds', () => {
  it('rounds and never shows zero', () => {
    expect(elapsedSeconds(0, 0)).toBe(1)
    expect(elapsedSeconds(0, 4400)).toBe(4)
    expect(elapsedSeconds(1000, 500)).toBe(1)
  })
})

describe('wordsOf', () => {
  it('splits on any whitespace', () => {
    expect(wordsOf('  a  b\nc ')).toEqual(['a', 'b', 'c'])
    expect(wordsOf('')).toEqual([])
  })
})

describe('AiWork', () => {
  it('shows the label and a timer while working', () => {
    const html = renderToStaticMarkup(
      <AiWork
        working
        label="Montando a vaga"
        doneLabel="Montou em {seconds}"
        startedAt={0}
        seconds={null}
        steps={[]}
      />,
    )
    expect(html).toContain('e-ai-shimmer')
    expect(html).toContain('Montando a vaga')
    expect(html).toContain('role="timer"')
  })

  it('shows the done label with the seconds and the steps', () => {
    const html = renderToStaticMarkup(
      <AiWork
        working={false}
        label="Montando a vaga"
        doneLabel="Montou em {seconds}"
        startedAt={null}
        seconds={7}
        steps={['Leu o pedido', 'Escreveu a vaga']}
      />,
    )
    expect(html).toContain('Montou em 7')
    expect(html).not.toContain('role="timer"')
    expect(html).toContain('Leu o pedido')
    expect(html).toContain('aria-expanded="true"')
  })
})

describe('StreamText', () => {
  it('keeps the full text for screen readers', () => {
    const html = renderToStaticMarkup(<StreamText text="Uma vaga de dados" />)
    expect(html).toContain('<span class="e-visually-hidden">Uma vaga de dados</span>')
  })

  it('follows the clock, so a slowed timer catches up instead of dragging the text out', () => {
    expect(wordsShown(150, 30, 0)).toBe(1)
    expect(wordsShown(150, 30, 1000)).toBe(30)
    expect(wordsShown(150, 30, 5000)).toBe(150)
    expect(wordsShown(150, 30, 60_000)).toBe(150)
  })
})

describe('AiTag', () => {
  it('uses the chip with the AI color', () => {
    expect(renderToStaticMarkup(<AiTag>Rascunho da IA</AiTag>)).toContain('class="e-chip e-ai-tag"')
  })
})

describe('RollNumber', () => {
  it('shows the current value once, with no leaving copy on first paint', () => {
    expect(renderToStaticMarkup(<RollNumber value={12}>12</RollNumber>)).toBe(
      '<span class="e-roll"><span>12</span></span>',
    )
  })
})
