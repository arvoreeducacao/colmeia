import type { MiddlewareHandler } from 'hono'
import { currentTheme, lightThemeStyle, type OrgTheme } from './index.js'

export function withThemeStyle(html: string, theme: OrgTheme): string {
  const style = `<style id="org-theme">${lightThemeStyle(theme).replaceAll('</', '<\\/')}</style>`
  const head = html.search(/<\/head>/i)
  if (head === -1) return html
  return `${html.slice(0, head)}${style}${html.slice(head)}`
}

export function allowOwnFonts(policy: string): string {
  if (/(^|;)\s*font-src\b/i.test(policy)) return policy
  if (!/(^|;)\s*default-src\s+'none'/i.test(policy)) return policy
  return `${policy.replace(/;\s*$/, '')}; font-src 'self'`
}

export function themedPages(theme: () => Promise<OrgTheme> = currentTheme): MiddlewareHandler {
  return async (c, next) => {
    await next()
    const type = c.res.headers.get('content-type') ?? ''
    if (!type.startsWith('text/html')) return
    const html = await c.res.text()
    const headers = new Headers(c.res.headers)
    headers.delete('content-length')
    const policy = headers.get('content-security-policy')
    if (policy) headers.set('content-security-policy', allowOwnFonts(policy))
    const status = c.res.status
    const body = withThemeStyle(html, await theme())
    c.res = undefined
    c.res = new Response(body, { status, headers })
  }
}
