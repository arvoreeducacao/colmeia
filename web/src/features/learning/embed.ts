const id = (value: string | null | undefined, pattern: RegExp) =>
  value && pattern.test(value) ? value : null

const youtubeId = /^[\w-]{6,20}$/
const driveId = /^[\w-]{10,100}$/
const vimeoId = /^\d{4,15}$/
const loomId = /^[\da-f]{16,64}$/

export function embedUrl(address: string): string | null {
  if (!URL.canParse(address)) return null
  const url = new URL(address)
  if (url.protocol !== 'https:') return null
  const host = url.hostname.replace(/^(www|m)\./, '')
  const parts = url.pathname.split('/').filter(Boolean)
  if (host === 'youtu.be') {
    const video = id(parts[0], youtubeId)
    return video ? `https://www.youtube-nocookie.com/embed/${video}` : null
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const named = ['embed', 'shorts', 'live'].includes(parts[0] ?? '') ? parts[1] : null
    const video = id(url.searchParams.get('v') ?? named, youtubeId)
    return video ? `https://www.youtube-nocookie.com/embed/${video}` : null
  }
  if (host === 'drive.google.com') {
    const file = id(parts[0] === 'file' ? parts[2] : url.searchParams.get('id'), driveId)
    return file ? `https://drive.google.com/file/d/${file}/preview` : null
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const video = id(parts[0] === 'video' ? parts[1] : parts[0], vimeoId)
    const hash = id(parts[0] === 'video' ? url.searchParams.get('h') : parts[1], /^[\da-f]{6,20}$/)
    return video ? `https://player.vimeo.com/video/${video}${hash ? `?h=${hash}` : ''}` : null
  }
  if (host === 'loom.com') {
    const video = id(parts[1], loomId)
    return video ? `https://www.loom.com/embed/${video}` : null
  }
  return null
}
