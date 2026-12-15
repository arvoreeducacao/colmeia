import { describe, expect, it } from 'vitest'
import { cleanSource, TemplateSyntaxError } from './cleanup.js'

const clean = (html: string, css = '') => cleanSource({ html, css })

describe('page cleanup', () => {
  it('keeps plain markup, template sections and relative links', () => {
    const result = clean('<ul>{{#openings}}<li><a href="{{url}}">{{title}}</a></li>{{/openings}}</ul>')
    expect(result.html).toBe(
      '<ul>{{#openings}}<li><a href="{{url}}" target="_top" rel="noopener noreferrer">{{title}}</a></li>{{/openings}}</ul>',
    )
    expect(result.removed).toEqual([])
  })

  it('removes scripts, frames, forms, embeds and inline styles', () => {
    const result = clean(
      '<script>alert(1)</script><iframe src="https://x.example"></iframe><form><input></form><object></object><p style="color:red">oi</p><style>p{}</style>',
    )
    expect(result.html).toBe('<p>oi</p>')
    expect(result.removed).toEqual(
      expect.arrayContaining(['script', 'frame', 'form', 'embed', 'inline_style']),
    )
  })

  it('removes event handlers and unsafe links', () => {
    const result = clean(
      '<img src="https://img.example/a.png" onerror="x()" alt="a"><a href="javascript:alert(1)">x</a><a href="http://plain.example">y</a>',
    )
    expect(result.html).toBe(
      '<img src="https://img.example/a.png" alt="a" /><a target="_top" rel="noopener noreferrer">x</a><a target="_top" rel="noopener noreferrer">y</a>',
    )
    expect(result.removed).toEqual(expect.arrayContaining(['event_handler', 'unsafe_url']))
  })

  it('turns unescaped values into escaped ones and drops partials', () => {
    const result = clean('<p>{{{headline}}} {{& company}} {{> footer}}</p>')
    expect(result.html).toBe('<p>{{headline}} {{company}} </p>')
    expect(result.removed).toEqual(expect.arrayContaining(['unescaped_value', 'partial']))
  })

  it('removes imports, escapes and script-like values from the CSS', () => {
    const result = clean(
      '<p>x</p>',
      '@import url(https://x.example/a.css);\nh1 { color: red; behavior: url(x.htc) }\n</style><script>',
    )
    expect(result.css).not.toMatch(/@import|behavior|<\//)
    expect(result.css).toContain('h1 { color: red;')
    expect(result.removed).toEqual(expect.arrayContaining(['css_import', 'css_unsafe']))
  })

  it('refuses a template that does not close its sections', () => {
    expect(() => clean('{{#openings}}<li>{{title}}</li>')).toThrow(TemplateSyntaxError)
  })
})
