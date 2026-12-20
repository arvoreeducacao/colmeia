export type EmailSender = 'person' | 'colleague' | 'elsewhere'

export function emailSender(
  registered: string | null | undefined,
  message: { from?: string | null; sameDomain?: boolean },
): EmailSender {
  const own = registered?.trim().toLowerCase()
  if (!message.from || (own && own === message.from.trim().toLowerCase())) return 'person'
  return message.sameDomain ? 'colleague' : 'elsewhere'
}
