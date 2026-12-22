import { createHash, randomBytes } from 'node:crypto'
import { parse } from 'hono/utils/cookie'

export const BROWSER_COOKIE = 'colmeia_coding'
export const BROWSER_COOKIE_SECONDS = 30 * 86_400

const KEY = /^[A-Za-z0-9_-]{43}$/

export const newBrowserKey = () => randomBytes(32).toString('base64url')

export const validBrowserKey = (key: string | undefined) => (key && KEY.test(key) ? key : null)

export const browserKeyHash = (key: string) => createHash('sha256').update(key).digest('hex')

export const browserKeyIn = (header: string | undefined) =>
  validBrowserKey(header ? parse(header, BROWSER_COOKIE)[BROWSER_COOKIE] : undefined)

export const browserCookiePath = (token: string) => `/public/recruiting/coding/${token}`
