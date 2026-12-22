export type Locale = 'pt' | 'en'

let current: Locale = 'pt'

export const getLocale = (): Locale => current

export function setLocale(locale: Locale): void {
  current = locale
  if (typeof document !== 'undefined') document.documentElement.lang = formatLocale()
}

export const formatLocale = () => (current === 'en' ? 'en-US' : 'pt-BR')

export const say = <T>(pt: T, en: T): T => (current === 'en' ? en : pt)

export const browserLocale = (languages: readonly string[]): Locale =>
  languages.some((language) => /^pt\b/i.test(language)) || !languages.length ? 'pt' : 'en'
