import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BriefSummary, BriefText } from './brief.js'

const html = (text: string, titled = false) => renderToStaticMarkup(<BriefText text={text} titled={titled} />)

describe('brief text', () => {
  it('formats headings, emphasis, code and links', () => {
    const out = html(
      '# Título\n\n**Nível:** pleno\n\n## O que fazer\n\nLeia `data/a_b.csv` e o [guia](https://example.com/g).',
      true,
    )
    expect(out).not.toContain('Título')
    expect(out).toContain('<p><strong>Nível:</strong> pleno</p>')
    expect(out).toContain('<h3>O que fazer</h3>')
    expect(out).toContain('<code>data/a_b.csv</code>')
    expect(out).toContain(
      '<a href="https://example.com/g" target="_blank" rel="noreferrer noopener">guia</a>',
    )
    expect(html('# Título')).toContain('Título')
    expect(html('Uma cerca (` ``` `) e `a`.')).toContain('(<code>```</code>) e <code>a</code>.')
  })

  it('keeps nested lists, numbering, tables and code blocks', () => {
    expect(html('1. Um:\n   - a;\n   - b.\n\n2. Dois\n- solto')).toBe(
      '<div class="md"><ol start="1"><li>Um:<ul><li>a;</li><li>b.</li></ul></li><li>Dois</li></ol><ul><li>solto</li></ul></div>',
    )
    const table = html('| Código | Quando |\n|---|---|\n| `ok` | sempre |')
    expect(table).toContain('<th scope="col">Código</th>')
    expect(table).toContain('<td><code>ok</code></td>')
    expect(html('```js\nconst a = **1**\n```')).toContain('<pre><code>const a = **1**</code></pre>')
    expect(html('```\nsem fim')).toContain('sem fim')
  })

  it('joins wrapped lines and keeps short ones apart', () => {
    const long = 'Quando uma editora nos entrega um livro, um processo tenta buscar'
    expect(html(`${long}\nos arquivos dele.`)).toContain('buscar os arquivos')
    expect(html('Linha um\nLinha dois')).toContain('Linha um\nLinha dois')
  })

  it('never turns the text into markup or unsafe links', () => {
    const out = html('<img src=x onerror=alert(1)> e [x](javascript:alert(1))')
    expect(out).not.toContain('<img')
    expect(out).not.toContain('<a ')
  })

  it('summarizes with the first paragraph that explains the problem', () => {
    const out = renderToStaticMarkup(
      <BriefSummary text={'# T\n\n**Nível:** x\n\n## C\n\nO job roda.\n\nMais.'} />,
    )
    expect(out).toBe('O job roda.')
  })
})
