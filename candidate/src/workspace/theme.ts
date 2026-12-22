import { useEffect, useState } from 'react'

const query = () => window.matchMedia('(prefers-color-scheme: dark)')

export function useDark(): boolean {
  const [dark, setDark] = useState(() => query().matches)
  useEffect(() => {
    const media = query()
    const update = () => setDark(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return dark
}

export const isMac = () => /mac|iphone|ipad/i.test(navigator.platform)
export const shortcut = (key: string) => (isMac() ? `⌘${key}` : `Ctrl ${key}`)
