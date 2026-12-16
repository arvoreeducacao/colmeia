import Mustache from 'mustache'
import sanitizeHtml from 'sanitize-html'
import type { CleanSource, CleanupCode, PageSource } from './types.js'

const allowedTags = [
  ...sanitizeHtml.defaults.allowedTags.filter((tag) => tag !== 'style'),
  'img',
  'picture',
  'source',
  'svg',
  'path',
  'circle',
  'rect',
  'g',
]

const htmlOptions: sanitizeHtml.IOptions = {
  allowedTags,
  allowedAttributes: {
    '*': ['class', 'id', 'lang', 'dir', 'title', 'role', 'aria-*', 'data-*'],
    a: ['href', 'target', 'rel'],
    img: ['src', 'srcset', 'alt', 'width', 'height', 'loading', 'decoding'],
    source: ['srcset', 'media', 'type'],
    svg: ['viewbox', 'width', 'height', 'fill', 'xmlns', 'aria-hidden'],
    path: ['d', 'fill', 'stroke', 'stroke-width'],
    circle: ['cx', 'cy', 'r', 'fill', 'stroke'],
    rect: ['x', 'y', 'width', 'height', 'rx', 'fill', 'stroke'],
    g: ['fill', 'stroke'],
    ol: ['start', 'reversed'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan', 'scope'],
  },
  allowedSchemes: ['https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['https', 'data'], source: ['https', 'data'] },
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => ({
      tagName,
      attribs: { ...attribs, target: '_top', rel: 'noopener noreferrer' },
    }),
  },
}

const htmlChecks: [CleanupCode, RegExp][] = [
  ['script', /<\s*script\b/i],
  ['frame', /<\s*(iframe|frame|frameset)\b/i],
  ['form', /<\s*(form|input|button|textarea|select)\b/i],
  ['embed', /<\s*(object|embed|applet|meta|link|base)\b/i],
  ['inline_style', /<\s*style\b|\sstyle\s*=/i],
  ['event_handler', /\son[a-z]+\s*=/i],
  ['unsafe_url', /(javascript|vbscript|data\s*:\s*text\/html)\s*:/i],
]

const unescapedTag = /\{\{\s*\{\s*([^}]*?)\s*\}\s*\}\}|\{\{\s*&\s*([^}]*?)\s*\}\}/g
const partialTag = /\{\{\s*>[^}]*\}\}/g

const cssRules: [CleanupCode, RegExp][] = [
  ['css_import', /@import[^;]*;?/gi],
  ['css_unsafe', /expression\s*\(|behavior\s*:|-moz-binding|javascript\s*:|<\/?|\\/gi],
]

function replaceNoting(
  text: string,
  pattern: RegExp,
  code: CleanupCode,
  removed: Set<CleanupCode>,
  replacement: (match: string, ...groups: string[]) => string = () => '',
): string {
  const next = text.replace(pattern, replacement)
  if (next !== text) removed.add(code)
  return next
}

function cleanTemplate(html: string, removed: Set<CleanupCode>): string {
  let template = replaceNoting(html, partialTag, 'partial', removed)
  template = replaceNoting(
    template,
    unescapedTag,
    'unescaped_value',
    removed,
    (_tag, triple, amp) => `{{${(triple ?? amp ?? '').trim()}}}`,
  )
  for (const [code, pattern] of htmlChecks) if (pattern.test(template)) removed.add(code)
  return sanitizeHtml(template, htmlOptions)
}

function cleanCss(css: string, removed: Set<CleanupCode>): string {
  return cssRules.reduce((clean, [code, pattern]) => replaceNoting(clean, pattern, code, removed), css)
}

export class TemplateSyntaxError extends Error {
  constructor(readonly detail: string) {
    super(`template syntax: ${detail}`)
  }
}

export function checkTemplate(html: string): void {
  try {
    Mustache.parse(html)
  } catch (error) {
    throw new TemplateSyntaxError(error instanceof Error ? error.message : String(error))
  }
}

export function cleanSource(source: PageSource): CleanSource {
  const removed = new Set<CleanupCode>()
  checkTemplate(source.html)
  const html = cleanTemplate(source.html, removed)
  const css = cleanCss(source.css, removed)
  return { html, css, removed: [...removed] }
}
