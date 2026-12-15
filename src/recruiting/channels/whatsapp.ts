import { createHmac, timingSafeEqual } from 'node:crypto'
import type { CandidateMessenger, OutboundMessage } from '../ports.js'

export type WhatsAppConfig = {
  token: string
  phoneNumberId: string
  appSecret: string
  verifyToken: string
  graphUrl: string
}

export type InboundWhatsApp = { id: string; from: string; text: string; phoneNumberId: string }

export function loadWhatsAppConfig(env: NodeJS.ProcessEnv = process.env): WhatsAppConfig | undefined {
  const { WHATSAPP_CLOUD_TOKEN, WHATSAPP_CLOUD_PHONE_NUMBER_ID, WHATSAPP_CLOUD_APP_SECRET } = env
  const verifyToken = env.WHATSAPP_CLOUD_VERIFY_TOKEN
  if (
    !WHATSAPP_CLOUD_TOKEN ||
    !WHATSAPP_CLOUD_PHONE_NUMBER_ID ||
    !WHATSAPP_CLOUD_APP_SECRET ||
    !verifyToken
  ) {
    return undefined
  }
  return {
    token: WHATSAPP_CLOUD_TOKEN,
    phoneNumberId: WHATSAPP_CLOUD_PHONE_NUMBER_ID,
    appSecret: WHATSAPP_CLOUD_APP_SECRET,
    verifyToken,
    graphUrl: (env.WHATSAPP_CLOUD_GRAPH_URL ?? 'https://graph.facebook.com/v25.0').replace(/\/$/, ''),
  }
}

export const phoneDigits = (phone: string) => phone.replace(/\D/g, '')

export function samePhone(a: string, b: string): boolean {
  const x = phoneDigits(a).replace(/^55/, '')
  const y = phoneDigits(b).replace(/^55/, '')
  if (x.length < 10 || y.length < 10) return false
  return x.slice(0, 2) === y.slice(0, 2) && x.slice(-8) === y.slice(-8)
}

export function signatureIsValid(rawBody: string, header: string | undefined, secret: string): boolean {
  if (!header?.startsWith('sha256=')) return false
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex'))
  const given = Buffer.from(header.slice('sha256='.length))
  return expected.length === given.length && timingSafeEqual(expected, given)
}

type WebhookPayload = {
  entry?: {
    changes?: {
      field?: string
      value?: {
        metadata?: { phone_number_id?: string }
        messages?: { id?: string; from?: string; type?: string; text?: { body?: string } }[]
      }
    }[]
  }[]
}

export function inboundMessages(payload: unknown, phoneNumberId: string): InboundWhatsApp[] {
  const found: InboundWhatsApp[] = []
  for (const entry of (payload as WebhookPayload).entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value
      if (change.field !== 'messages' || value?.metadata?.phone_number_id !== phoneNumberId) continue
      for (const message of value.messages ?? []) {
        const text = message.type === 'text' ? message.text?.body?.trim() : undefined
        if (message.id && message.from && text) {
          found.push({ id: message.id, from: message.from, text, phoneNumberId })
        }
      }
    }
  }
  return found
}

export class WhatsAppError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function createWhatsAppMessenger(
  config: WhatsAppConfig,
  fetcher: typeof fetch = fetch,
): CandidateMessenger {
  return {
    async send(message: OutboundMessage) {
      if (message.channel !== 'whatsapp') throw new WhatsAppError(0, 'not a whatsapp message')
      const to = phoneDigits(message.to)
      const payload = message.template
        ? {
            messaging_product: 'whatsapp',
            to,
            type: 'template',
            template: {
              name: message.template.name,
              language: { code: message.template.language },
              components: [
                {
                  type: 'body',
                  parameters: message.template.params.map((text) => ({ type: 'text', text })),
                },
              ],
            },
          }
        : { messaging_product: 'whatsapp', to, type: 'text', text: { body: message.body } }
      const response = await fetcher(`${config.graphUrl}/${config.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.token}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = (await response.json().catch(() => ({}))) as {
        messages?: { id?: string }[]
        error?: { code?: number }
      }
      const id = body.messages?.[0]?.id
      if (!response.ok || !id) {
        throw new WhatsAppError(
          response.status,
          `whatsapp send failed with code ${body.error?.code ?? 'unknown'}`,
        )
      }
      return { externalId: id }
    },
  }
}
