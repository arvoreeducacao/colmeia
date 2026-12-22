export type OutboundEmail = {
  to: string
  fromAddress: string
  fromName: string
  subject: string
  html: string
  text: string
}

export type SendResult = { delivered: boolean; dryRun: boolean }

export type SendProvider = {
  readonly id: 'log' | 'cloudflare'
  send(email: OutboundEmail): Promise<SendResult>
}

export function maskEmail(address: string): string {
  const [user = '', domain] = address.split('@')
  if (!domain) return '***'
  return `${user.slice(0, 2)}${'*'.repeat(Math.max(1, user.length - 2))}@${domain}`
}

export function logProvider(log: (line: string) => void = console.info): SendProvider {
  return {
    id: 'log',
    async send(email) {
      log(`[track-email:dry-run] to=${maskEmail(email.to)} from=${email.fromAddress}`)
      return { delivered: false, dryRun: true }
    },
  }
}

type CloudflarePayload = { success?: boolean; errors?: { message?: string }[] } | null

export function cloudflareProvider(options: {
  accountId: string
  token: string
  fetch?: typeof fetch
}): SendProvider {
  const call = options.fetch ?? fetch
  return {
    id: 'cloudflare',
    async send(email) {
      const response = await call(
        `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(options.accountId)}/email/sending/send`,
        {
          method: 'POST',
          headers: { authorization: `Bearer ${options.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            from: { address: email.fromAddress, name: email.fromName },
            to: email.to,
            subject: email.subject,
            html: email.html,
            text: email.text,
          }),
        },
      )
      const payload = (await response.json().catch(() => null)) as CloudflarePayload
      if (response.status === 200 && payload?.success) return { delivered: true, dryRun: false }
      const reasons = (payload?.errors ?? []).map((item) => item.message).filter(Boolean)
      throw new Error(
        `e-mail send failed with status ${response.status}${reasons.length ? `: ${reasons.join(', ')}` : ''}`,
      )
    },
  }
}
