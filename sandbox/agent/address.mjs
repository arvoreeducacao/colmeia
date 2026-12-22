const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '0.0.0.0', '[::1]'])
const LISTENING = '0A'

export function listeningPorts(procNetTcp, hidden = new Set()) {
  const ports = new Set()
  for (const line of procNetTcp.split('\n')) {
    const fields = line.trim().split(/\s+/)
    if (fields.length < 4 || fields[3] !== LISTENING) continue
    const port = Number.parseInt(fields[1].split(':').pop() ?? '', 16)
    if (Number.isInteger(port) && port >= 1024 && !hidden.has(port)) ports.add(port)
  }
  return [...ports].sort((a, b) => a - b)
}

export function targetUrl(address, { filesPort, hidden }) {
  const port = Number(address?.port)
  const path = typeof address?.path === 'string' && address.path.startsWith('/') ? address.path : '/'
  if (path.length > 4_000) return null
  if (port === 0) return new URL(path.replace(/^\/+/, '/'), `http://localhost:${filesPort}`).href
  if (!Number.isInteger(port) || port < 1024 || port > 65_535 || hidden.has(port)) return null
  return new URL(path.replace(/^\/+/, '/'), `http://localhost:${port}`).href
}

export function addressOf(url, filesPort) {
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  if (!/^https?:$/.test(parsed.protocol) || !LOCAL_HOSTS.has(parsed.hostname)) return null
  const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80))
  return {
    port: port === filesPort ? 0 : port,
    path: `${parsed.pathname}${parsed.search}${parsed.hash}`,
  }
}
