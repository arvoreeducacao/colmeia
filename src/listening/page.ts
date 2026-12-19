import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { MAX_MESSAGE_LENGTH, MAX_REPORT_LENGTH, statusLabel } from './model.js'
import { ListeningError, type ListeningService } from './service.js'
import type { FollowView } from './slack.js'

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

const shortDate = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}/${iso.slice(0, 4)}`

const style = `
:root{color-scheme:light;--ink:var(--brand-ink,#1d2321);--muted:var(--brand-ink-2,#56615c);--line:var(--brand-line,#d5dbd8);--accent:var(--brand-action-text,#1f5f4a);--fill:var(--brand-action,#1f5f4a);--on-fill:var(--brand-on-action,#fff);--soft:var(--brand-action-soft,#eef3f1);--surface:var(--brand-surface,#fff);--warn:#8a3b12}
*{box-sizing:border-box}
body{margin:0;font:16px/1.55 var(--brand-font,system-ui,-apple-system,"Segoe UI",sans-serif);color:var(--ink);background:var(--brand-bg,#fafbfa)}
main{max-width:640px;margin:0 auto;padding:40px 20px 64px}
h1{font-family:var(--brand-font-display,inherit);font-size:1.6rem;line-height:1.25;margin:0 0 12px}
h2{font-size:1.1rem;margin:28px 0 8px}
p{margin:0 0 12px}
.muted{color:var(--muted)}
label{display:block;font-weight:600;margin:20px 0 6px}
textarea,input[type=text]{width:100%;font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:var(--brand-radius-control,8px);background:var(--surface);color:var(--ink)}
textarea{min-height:200px;resize:vertical}
textarea:focus,input:focus,button:focus{outline:3px solid var(--accent);outline-offset:1px}
fieldset{border:1px solid var(--line);border-radius:var(--brand-radius-control,8px);padding:12px 16px;margin:20px 0 0}
legend{font-weight:600;padding:0 4px}
.check{display:flex;gap:8px;align-items:center;font-weight:400;margin:6px 0}
button{margin-top:24px;font:inherit;font-weight:600;padding:10px 18px;border:0;border-radius:var(--brand-radius-control,8px);background:var(--fill);color:var(--on-fill);cursor:pointer}
.box{background:var(--soft);border-radius:var(--brand-radius,10px);padding:16px 18px;margin:16px 0}
.code{font:600 1.25rem ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.04em}
.error{color:var(--warn);font-weight:600}
.message{border-top:1px solid var(--line);padding:12px 0}
.message strong{display:block}
.pre{white-space:pre-wrap}
nav{margin-top:32px}
a{color:var(--accent)}
`

function layout(title: string, body: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(title)}</title><style>${style}</style></head><body><main>${body}</main></body></html>`
}

export const pageText = {
  title: 'Canal de escuta',
  intro: (names: string, count: number) =>
    `Conte uma situação que você viveu ou viu no trabalho. Só ${names} ${count === 1 ? 'lê' : 'leem'} os relatos. A liderança e quem administra a Colmeia não leem.`,
  anonymous:
    'Esta página não pede login e não guarda quem você é. Se quiser se identificar, escreva o seu nome no relato.',
  noRecipients: 'O canal de escuta ainda não tem quem receba os relatos. Procure o time de Gente.',
  textLabel: 'O que aconteceu',
  textHint: 'Quando, onde e quem estava envolvido. Escreva com as suas palavras.',
  exclude: 'Se o relato envolve alguém que recebe, marque quem não deve ler',
  send: 'Enviar relato',
  follow: 'Já fez um relato? Acompanhe aqui',
  sentTitle: 'Relato enviado',
  keep: 'Guarde o protocolo e a chave. Com eles você lê as respostas e acrescenta o que quiser. Esta é a única vez que a chave aparece.',
  protocol: 'Protocolo',
  key: 'Chave',
  followTitle: 'Acompanhar um relato',
  open: 'Abrir',
  notFound: 'Não achei um relato com esse protocolo e essa chave.',
  received: (date: string, status: string) => `Recebido em ${date}. Situação: ${status}.`,
  yourReport: 'O seu relato',
  you: 'Você',
  them: 'Quem recebe',
  addLabel: 'Acrescentar uma mensagem',
  add: 'Enviar mensagem',
  added: 'Mensagem enviada.',
  empty: 'Escreva o relato antes de enviar.',
  keepOne: 'Deixe pelo menos uma pessoa para ler o relato.',
  back: 'Fazer outro relato',
}

const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

function formPage(recipients: readonly { id: string; name: string }[], error?: string, text = ''): string {
  if (recipients.length === 0)
    return layout(pageText.title, `<h1>${pageText.title}</h1><p>${pageText.noRecipients}</p>`)
  const exclude =
    recipients.length > 1
      ? `<fieldset><legend>${pageText.exclude}</legend>${recipients
          .map(
            (recipient) =>
              `<label class="check"><input type="checkbox" name="exclude" value="${escapeHtml(recipient.id)}"> ${escapeHtml(recipient.name)}</label>`,
          )
          .join('')}</fieldset>`
      : ''
  return layout(
    pageText.title,
    `<h1>${pageText.title}</h1>
<p>${escapeHtml(pageText.intro(joinNames(recipients.map((recipient) => recipient.name)), recipients.length))}</p>
<p class="muted">${pageText.anonymous}</p>
${error ? `<p class="error" role="alert">${error}</p>` : ''}
<form method="post" action="/public/listening">
<label for="text">${pageText.textLabel}</label>
<p class="muted" id="text-hint">${pageText.textHint}</p>
<textarea id="text" name="text" required maxlength="${MAX_REPORT_LENGTH}" aria-describedby="text-hint">${escapeHtml(text)}</textarea>
${exclude}
<button type="submit">${pageText.send}</button>
</form>
<nav><a href="/public/listening/follow">${pageText.follow}</a></nav>`,
  )
}

function sentPage(protocol: string, key: string): string {
  return layout(
    pageText.sentTitle,
    `<h1>${pageText.sentTitle}</h1>
<div class="box"><p>${pageText.protocol}</p><p class="code">${escapeHtml(protocol)}</p><p>${pageText.key}</p><p class="code">${escapeHtml(key)}</p></div>
<p>${pageText.keep}</p>
<nav><a href="/public/listening/follow">${pageText.follow}</a></nav>`,
  )
}

function followForm(error?: string): string {
  return layout(
    pageText.followTitle,
    `<h1>${pageText.followTitle}</h1>
${error ? `<p class="error" role="alert">${error}</p>` : ''}
<form method="post" action="/public/listening/follow">
<label for="protocol">${pageText.protocol}</label>
<input type="text" id="protocol" name="protocol" required autocomplete="off" spellcheck="false">
<label for="key">${pageText.key}</label>
<input type="text" id="key" name="key" required autocomplete="off" spellcheck="false">
<button type="submit">${pageText.open}</button>
</form>
<nav><a href="/public/listening">${pageText.back}</a></nav>`,
  )
}

function followPage(view: FollowView, protocol: string, key: string, notice?: string): string {
  const messages = view.messages
    .map(
      (message) =>
        `<div class="message"><strong>${message.author === 'reporter' ? pageText.you : pageText.them}, ${shortDate(message.at)}</strong><p class="pre">${escapeHtml(message.text)}</p></div>`,
    )
    .join('')
  return layout(
    pageText.followTitle,
    `<h1>${pageText.protocol} ${escapeHtml(view.protocol)}</h1>
<p>${pageText.received(shortDate(view.receivedOn), statusLabel[view.status])}</p>
${notice ? `<p role="status">${notice}</p>` : ''}
<h2>${pageText.yourReport}</h2>
<p class="pre">${escapeHtml(view.content)}</p>
${messages}
<form method="post" action="/public/listening/follow/messages">
<input type="hidden" name="protocol" value="${escapeHtml(protocol)}">
<input type="hidden" name="key" value="${escapeHtml(key)}">
<label for="text">${pageText.addLabel}</label>
<textarea id="text" name="text" required maxlength="${MAX_MESSAGE_LENGTH}"></textarea>
<button type="submit">${pageText.add}</button>
</form>
<nav><a href="/public/listening">${pageText.back}</a></nav>`,
  )
}

const field = (body: Record<string, unknown>, name: string) => {
  const value = body[name]
  return typeof value === 'string' ? value : ''
}

const list = (body: Record<string, unknown>, name: string) => {
  const value = body[name]
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  return typeof value === 'string' ? [value] : []
}

export function createListeningPage(service: ListeningService): Hono {
  const page = new Hono()
  page.use('*', bodyLimit({ maxSize: 128 * 1024 }))
  page.use('*', async (c, next) => {
    await next()
    c.header('cache-control', 'no-store')
    c.header('referrer-policy', 'no-referrer')
    c.header('x-content-type-options', 'nosniff')
    c.header(
      'content-security-policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    )
  })

  page.get('/', async (c) => c.html(formPage(await service.recipientChoices())))
  page.post('/', async (c) => {
    const body = await c.req.parseBody({ all: true })
    const text = field(body, 'text').trim()
    const recipients = await service.recipientChoices()
    if (!text) return c.html(formPage(recipients, pageText.empty), 400)
    try {
      const { report, key } = await service.submit({
        text,
        excluded: list(body, 'exclude'),
        channel: 'web',
        reporterId: null,
      })
      return c.html(sentPage(report.protocol, key), 201)
    } catch (error) {
      if (error instanceof ListeningError && error.code === 'no_recipients') return c.html(formPage([]), 409)
      if (error instanceof ListeningError) return c.html(formPage(recipients, pageText.keepOne, text), 400)
      throw error
    }
  })
  page.get('/follow', (c) => c.html(followForm()))
  page.post('/follow', async (c) => {
    const body = await c.req.parseBody()
    const protocol = field(body, 'protocol').trim().toUpperCase()
    const key = field(body, 'key').trim().toUpperCase()
    const found = protocol && key ? await service.follow(protocol, key) : undefined
    if (!found) return c.html(followForm(pageText.notFound), 404)
    return c.html(followPage(found.view, protocol, key))
  })
  page.post('/follow/messages', async (c) => {
    const body = await c.req.parseBody()
    const protocol = field(body, 'protocol').trim().toUpperCase()
    const key = field(body, 'key').trim().toUpperCase()
    const text = field(body, 'text').trim().slice(0, MAX_MESSAGE_LENGTH)
    const found = protocol && key ? await service.follow(protocol, key) : undefined
    if (!found) return c.html(followForm(pageText.notFound), 404)
    if (!text) return c.html(followPage(found.view, protocol, key))
    await service.addReporterMessage(found.report, text, { protocol, key })
    const fresh = await service.follow(protocol, key)
    return c.html(followPage(fresh?.view ?? found.view, protocol, key, pageText.added))
  })
  return page
}
