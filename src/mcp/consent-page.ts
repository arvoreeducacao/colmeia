const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const styles = `body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: var(--brand-bg, #f7f5f0); font-family: var(--brand-font, system-ui, sans-serif); color: var(--brand-ink, #1d1d1b); }
main { width: min(440px, calc(100vw - 32px)); padding: 32px; border-radius: var(--brand-radius-sheet, 16px); background: var(--brand-surface, #fff); box-shadow: 0 1px 3px rgba(0,0,0,.08); }
h1 { font-family: var(--brand-font-display, inherit); margin: 0 0 12px; font-size: 22px; line-height: 1.25; }
p { margin: 0 0 12px; line-height: 1.5; }
.who { color: var(--brand-ink-2, #5c5a55); font-size: 14px; }
ul { margin: 0 0 20px; padding-left: 20px; line-height: 1.6; }
.actions { display: flex; gap: 12px; flex-wrap: wrap; }
button { min-height: 44px; padding: 0 20px; border-radius: var(--brand-radius-control, 8px); border: 1px solid var(--brand-action-text, #23306b); font: inherit; font-weight: 600; cursor: pointer; }
button[value="allow"] { background: var(--brand-action, #23306b); border-color: var(--brand-action, #23306b); color: var(--brand-on-action, #fff); }
button[value="deny"] { background: var(--brand-surface, #fff); color: var(--brand-action-text, #23306b); }
button:focus-visible { outline: 3px solid var(--brand-action-text, #f2b233); outline-offset: 2px; }`

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${styles}</style>
</head>
<body><main>${body}</main></body>
</html>`
}

export type ConsentPage = {
  clientName: string
  redirectHost: string
  personName: string
  fields: Record<string, string>
}

export function renderConsentPage(input: ConsentPage): string {
  const hidden = Object.entries(input.fields)
    .map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`)
    .join('')
  return page(
    'Conectar à Colmeia',
    `<h1>${escapeHtml(input.clientName)} quer usar a Colmeia em seu nome</h1>
<p class="who">Você entrou como ${escapeHtml(input.personName)}.</p>
<p>Se você permitir, o assistente vai:</p>
<ul>
<li>ver e fazer só o que você já vê e faz na Colmeia;</li>
<li>deixar registrada cada leitura de dado protegido, como acontece na tela.</li>
</ul>
<p class="who">Depois de permitir, você volta para ${escapeHtml(input.redirectHost)}.</p>
<form method="post" action="/oauth/authorize">${hidden}
<div class="actions">
<button type="submit" name="decision" value="allow">Permitir</button>
<button type="submit" name="decision" value="deny">Cancelar</button>
</div>
</form>`,
  )
}

export function renderErrorPage(message: string): string {
  return page(
    'Não deu para conectar',
    `<h1>Não deu para conectar à Colmeia</h1><p>${escapeHtml(message)}</p>`,
  )
}

export const errorMessages = {
  unknownClient:
    'O assistente que pediu acesso não está registrado ou mandou um endereço de volta diferente. Conecte de novo pelo assistente.',
  expired: 'O pedido de acesso expirou. Volte ao assistente e conecte de novo.',
}
