import type { EmployerReviewAlert } from './types.js'

export type ReviewAlertNotifier = {
  notify(alert: EmployerReviewAlert): Promise<void>
}

const sourceNames: Record<EmployerReviewAlert['source'], string> = { glassdoor: 'Glassdoor' }

export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export function formatRating(rating: number): string {
  return rating.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}

export function reviewAlertText(alert: EmployerReviewAlert): string {
  const source = sourceNames[alert.source]
  const what = alert.kind === 'interview_review' ? 'de entrevista' : 'da empresa'
  const headline =
    alert.count > 1
      ? `${alert.count} avaliações novas ${what} no ${source}`
      : `Avaliação nova ${what} no ${source}`
  const details = [
    alert.rating === null ? null : `nota ${formatRating(alert.rating)} de 5`,
    alert.title === null ? null : `“${escapeSlack(alert.title)}”`,
  ].filter((part): part is string => part !== null)
  const link = alert.url
    ? `<${escapeSlack(alert.url).replace(/\|/g, '%7C')}|Ler no ${source}>`
    : `Leia no painel de empresa do ${source}.`
  return [`*${headline}*`, details.join(' · '), link].filter(Boolean).join('\n')
}

export function createSlackWebhookNotifier(
  webhookUrl: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = 5000,
): ReviewAlertNotifier {
  const url = new URL(webhookUrl)
  if (url.protocol !== 'https:') throw new Error('the alert webhook must use https')
  return {
    async notify(alert) {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: reviewAlertText(alert), unfurl_links: false }),
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) throw new Error(`alert webhook answered ${response.status}`)
    },
  }
}
