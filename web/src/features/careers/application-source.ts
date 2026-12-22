export const shareChannels = ['linkedin', 'indeed', 'instagram', 'whatsapp', 'other_site'] as const
export type ShareChannel = (typeof shareChannels)[number]

export const careersPageSource = 'careers_page'
export type ApplicationSource = ShareChannel | typeof careersPageSource

type Store = Pick<Storage, 'getItem' | 'setItem'>

const storageKey = (slug: string) => `colmeia.source.${slug}`

const channelOf = (value: string | null | undefined): ShareChannel | null =>
  shareChannels.find((channel) => channel === value) ?? null

const session = (): Store | null => {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}

export const sharePagePath = (slug: string, channel: ShareChannel) =>
  `/careers/${encodeURIComponent(slug)}?from=${channel}`

export function applicationSource(
  slug: string,
  search: string,
  store: Store | null = session(),
): ApplicationSource {
  const fromLink = channelOf(new URLSearchParams(search).get('from'))
  try {
    if (fromLink) store?.setItem(storageKey(slug), fromLink)
    return fromLink ?? channelOf(store?.getItem(storageKey(slug))) ?? careersPageSource
  } catch {
    return fromLink ?? careersPageSource
  }
}
