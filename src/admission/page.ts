import type { DocumentRow, LinkPage } from './service.js'
import { dayLabel } from './time.js'

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const errors: Record<string, string> = {
  too_large: 'O arquivo passou de 10 MB. Mande uma foto menor ou um PDF mais leve.',
  missing: 'Escolha um arquivo antes de enviar.',
  file: 'Só dá para mandar foto (JPG, PNG ou WebP) ou PDF, com até 10 MB.',
  locked: 'Os documentos já estão com o time de Gente. Se precisar trocar algum, fale com eles.',
}

function status(row: DocumentRow): { label: string; tone: 'ok' | 'warn' | 'todo' } {
  if (row.status === 'received') return { label: 'Recebido e conferido', tone: 'ok' }
  if (row.status === 'unchecked') return { label: 'Recebido; o time de Gente vai conferir', tone: 'ok' }
  if (row.status === 'refused')
    return { label: `Mande de novo: ${row.issue ?? 'confira o arquivo'}`, tone: 'warn' }
  return { label: row.required ? 'Falta mandar' : 'Se tiver, mande', tone: 'todo' }
}

export function renderLinkPage(
  page: LinkPage,
  options: { link: string; sent: string | null; error: string | null; timeZone: string },
): string {
  const done = page.documents.filter((row) => row.status === 'received' || row.status === 'unchecked').length
  const sentRow = options.sent ? page.documents.find((row) => row.key === options.sent) : undefined
  const flash = options.error
    ? `<p class="flash warn" role="alert">${escapeHtml(errors[options.error] ?? errors.file)}</p>`
    : sentRow
      ? `<p class="flash ${sentRow.status === 'refused' ? 'warn' : 'ok'}" role="status">${escapeHtml(
          sentRow.status === 'refused'
            ? `${sentRow.name}: ${sentRow.issue ?? 'mande de novo'}`
            : `${sentRow.name}: recebido. Obrigado!`,
        )}</p>`
      : ''
  const rows = page.documents
    .map((row) => {
      const { label, tone } = status(row)
      const received = row.status === 'received' || row.status === 'unchecked'
      const form = page.open
        ? `<form method="post" action="/public/admission/${escapeHtml(options.link)}/documents/${escapeHtml(row.key)}" enctype="multipart/form-data">
            <label class="pick ${received ? 'quiet' : ''}">${received ? 'Trocar arquivo' : 'Escolher arquivo'}<input name="file" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required aria-label="${escapeHtml(`${received ? 'Trocar' : 'Escolher'} o arquivo: ${row.name}`)}"></label>
            <span class="chosen">Arquivo escolhido</span>
            <button type="submit">Enviar</button>
          </form>`
        : ''
      return `<li class="doc">
        <div class="head"><h2>${escapeHtml(row.name)}</h2><span class="tag ${tone}">${escapeHtml(label)}</span></div>
        ${form}
      </li>`
    })
    .join('\n')
  const due = page.dueDate ? ` até ${escapeHtml(dayLabel(page.dueDate, options.timeZone))}` : ''
  const intro = page.open
    ? `Mande cada documento${due}. Pode ser uma foto nítida, com o documento inteiro, ou um PDF.`
    : 'Recebemos os seus documentos e o time de Gente está conferindo.'
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Documentos da sua admissão</title>
<style>
  :root { color-scheme: light; --ink: #1d1d1f; --muted: #5f6368; --line: #dadce0; --ok: #1e6b3a; --warn: #8a5300; --accent: #2f3a8f; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; color: var(--ink); background: #f7f7f5; }
  main { max-width: 640px; margin: 0 auto; padding: 32px 20px 64px; }
  h1 { font-size: 1.5rem; margin: 0 0 8px; }
  p { margin: 0 0 16px; color: var(--muted); }
  .count { font-weight: 600; color: var(--ink); }
  .flash { padding: 12px 14px; border-radius: 10px; background: #fff; border: 1px solid var(--line); color: var(--ink); }
  .flash.ok { border-color: #b7dcc3; }
  .flash.warn { border-color: #ecd3a5; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  .doc { min-width: 0; background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 16px; }
  .head { display: flex; flex-wrap: wrap; gap: 8px; align-items: baseline; justify-content: space-between; }
  h2 { font-size: 1rem; margin: 0; }
  .tag { font-size: .875rem; color: var(--muted); }
  .tag.ok { color: var(--ok); }
  .tag.warn { color: var(--warn); }
  form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
  .pick { position: relative; display: inline-flex; align-items: center; font-weight: 600; padding: 7px 15px; border-radius: 8px; border: 1px solid var(--line); background: #fff; color: var(--ink); cursor: pointer; }
  .pick.quiet { color: var(--muted); font-weight: 500; }
  .pick input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .pick:focus-within { outline: 3px solid #9aa5e6; outline-offset: 2px; }
  .chosen { display: none; font-size: .875rem; color: var(--ok); }
  form:has(input:valid) .chosen { display: inline; }
  button { font: inherit; font-weight: 600; padding: 8px 16px; border-radius: 8px; border: 0; background: var(--accent); color: #fff; cursor: pointer; }
  button:focus-visible { outline: 3px solid #9aa5e6; outline-offset: 2px; }
</style>
</head>
<body>
<main>
  <h1>Oi, ${escapeHtml(page.firstName)}! Estes são os documentos da sua admissão.</h1>
  <p>${intro} <span class="count">${done} de ${page.documents.length} recebidos.</span></p>
  ${flash}
  <ul>
  ${rows}
  </ul>
</main>
</body>
</html>`
}
