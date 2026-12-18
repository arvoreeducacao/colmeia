import { createHash } from 'node:crypto'
import { type OrgTheme, themeStyle } from '../theme/index.js'
import { icons } from './icons.js'
import { CPF_DOCUMENT, CPF_NUMBER, type DocumentRow, type LinkPage } from './service.js'
import { dayLabel } from './time.js'

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

const errors: Record<string, string> = {
  too_large: 'O arquivo passou de 10 MB. Envie uma foto menor ou um PDF mais leve.',
  missing: 'Escolha um arquivo antes de enviar.',
  file: 'Só é possível enviar foto (JPG, PNG ou WebP) ou PDF, com até 10 MB.',
  locked: 'Os documentos já estão com o time de Gente. Para trocar algum, fale com o time.',
}

type Tone = 'todo' | 'optional' | 'review' | 'ok' | 'redo'

function status(row: DocumentRow): { label: string; tone: Tone } {
  if (row.status === 'received') return { label: 'Conferido', tone: 'ok' }
  if (row.status === 'unchecked') return { label: 'Enviado. O time de Gente vai conferir.', tone: 'review' }
  if (row.status === 'refused')
    return { label: `Envie de novo: ${row.issue ?? 'confira o arquivo'}`, tone: 'redo' }
  if (row.key === CPF_DOCUMENT)
    return row.required
      ? { label: 'Falta enviar. Se o RG ou a CNH mostram o número do CPF, não precisa.', tone: 'todo' }
      : { label: 'Não precisa: o número já está no RG ou na CNH.', tone: 'optional' }
  return row.required ? { label: 'Falta enviar', tone: 'todo' } : { label: 'Opcional', tone: 'optional' }
}

const mark: Record<Tone, string> = {
  todo: '<span class="ring" aria-hidden="true"></span>',
  optional: '<span class="ring dashed" aria-hidden="true"></span>',
  review: `<span class="badge review">${icons.clock}</span>`,
  ok: `<span class="badge ok">${icons.check}</span>`,
  redo: `<span class="badge redo">${icons.alert}</span>`,
}

const isSent = (row: DocumentRow) => row.status === 'received' || row.status === 'unchecked'

const styles = `
  :root { --st-ok: #0e9384; --st-warn: #c7861c; --st-risk: #c2372b; --st-warn-soft: color-mix(in srgb, var(--st-warn) 12%, var(--brand-surface)); }
  * { box-sizing: border-box; }
  body { margin: 0; font: 16px/1.5 var(--brand-font); color: var(--brand-ink); background: var(--brand-bg); }
  .top { max-width: 640px; margin: 0 auto; padding: 24px 20px 0; }
  .top .logo { display: block; height: 28px; width: auto; }
  .brand-name { font-family: var(--brand-font-display); font-weight: 700; font-size: 20px; }
  main { max-width: 640px; margin: 0 auto; padding: 32px 20px 64px; }
  .display { font-family: var(--brand-font-display); font-weight: 800; font-variation-settings: "SOFT" 100, "WONK" 1, "opsz" 96; letter-spacing: -0.01em; }
  h1 { font-size: 32px; line-height: 1.1; margin: 0 0 12px; }
  .lead { margin: 0 0 24px; font-size: 16px; color: var(--brand-ink-2); max-width: 34em; }
  .progress { margin: 0 0 24px; }
  .progress p { margin: 0 0 8px; font-size: 16px; font-weight: 700; }
  .bar { height: 12px; border-radius: 9999px; background: var(--brand-line-soft); box-shadow: inset 0 0 0 1.5px var(--brand-line); overflow: hidden; }
  .bar i { display: block; height: 100%; background: var(--brand-action); border-radius: 9999px; }
  .flash { display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; border-radius: var(--brand-radius-small); margin: 0 0 24px; background: var(--brand-surface); box-shadow: inset 0 0 0 1.5px var(--brand-line); }
  .flash.warn { background: var(--st-warn-soft); }
  .flash .badge { flex: none; }
  ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 16px; }
  .doc { background: var(--brand-surface); border-radius: var(--brand-radius); padding: 20px; box-shadow: inset 0 0 0 1.5px var(--brand-line), 0 4px 8px -4px rgb(0 0 0 / 0.08), 0 14px 18px -14px rgb(0 0 0 / 0.18); }
  .doc.redo { background: var(--st-warn-soft); }
  .head { display: flex; gap: 12px; align-items: flex-start; }
  .head > div { min-width: 0; }
  h2 { font-size: 17px; line-height: 1.3; margin: 2px 0 2px; font-weight: 700; }
  .state { margin: 0; font-size: 14px; color: var(--brand-ink-2); }
  .redo .state { color: var(--brand-ink); }
  .ring, .badge { flex: none; width: 28px; height: 28px; border-radius: 9999px; display: inline-flex; align-items: center; justify-content: center; }
  .ring { box-shadow: inset 0 0 0 2px var(--brand-ink-3); }
  .ring.dashed { box-shadow: none; border: 2px dashed var(--brand-ink-3); }
  .badge .icon { width: 18px; height: 18px; }
  .badge.ok { background: var(--st-ok); color: #fff; }
  .badge.review { background: var(--brand-line-soft); color: var(--brand-ink); }
  .badge.redo { background: var(--st-risk); color: #fff; }
  form { margin: 16px 0 0; display: grid; gap: 12px; }
  .pick { position: relative; display: flex; align-items: center; justify-content: center; gap: 10px; min-height: 64px; padding: 12px 16px; border-radius: var(--brand-radius-small); background: var(--brand-line-soft); box-shadow: inset 0 3px 0 rgb(0 0 0 / 0.06), inset 0 0 0 1.5px var(--brand-line); font-weight: 700; cursor: pointer; text-align: center; }
  .pick input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .pick:focus-within { outline: 3px solid var(--brand-ink); outline-offset: 2px; }
  .number { font-weight: 700; margin-bottom: -6px; }
  .field-error { margin: 0; font-size: 14px; color: var(--st-risk); font-weight: 600; }
  .cpf input[aria-invalid="true"] { box-shadow: inset 0 0 0 2px var(--st-risk); }
  .cpf input { font: inherit; font-weight: 400; min-height: 48px; padding: 0 14px; border-radius: var(--brand-radius-small); border: 0; background: var(--brand-surface); color: var(--brand-ink); box-shadow: inset 0 0 0 1.5px var(--brand-line); }
  .cpf input:focus-visible { outline: 3px solid var(--brand-ink); outline-offset: 2px; }
  .pick.quiet { min-height: 48px; background: transparent; box-shadow: none; justify-content: flex-start; padding: 0; font-weight: 600; color: var(--brand-action-text); text-decoration: underline; text-underline-offset: 3px; }
  .doc.ok form, .doc.review form { margin: 4px 0 0 40px; gap: 4px; }
  .chosen { display: none; margin: 0; font-size: 14px; color: var(--brand-ink); }
  .send { justify-self: start; font: inherit; font-weight: 700; min-height: 48px; padding: 0 22px; border-radius: var(--brand-radius-control); border: 2px solid var(--brand-ink); background: var(--brand-action); color: var(--brand-on-action); box-shadow: 0 4px 0 var(--brand-ink); cursor: pointer; transition: translate .12s ease-out, box-shadow .12s ease-out; }
  .send:active { translate: 0 4px; box-shadow: none; }
  .send:focus-visible { outline: 3px solid var(--brand-ink); outline-offset: 3px; }
  @supports selector(:has(a)) {
    form .send { display: none; }
    form.typed .send { display: inline-flex; align-items: center; }
    form:has(input:valid) .send { display: inline-flex; align-items: center; }
    form:has(input:valid) .chosen { display: block; }
    form:has(input:valid) .pick:not(.quiet) { background: var(--brand-surface); }
  }
  .done { text-align: center; padding: 40px 24px; border-radius: var(--brand-radius-sheet); background: var(--brand-surface); box-shadow: inset 0 0 0 1.5px var(--brand-line), 0 4px 8px -4px rgb(0 0 0 / 0.08), 0 14px 18px -14px rgb(0 0 0 / 0.18); margin: 0 0 24px; }
  .done .badge { width: 64px; height: 64px; margin: 0 auto 16px; }
  .done .badge .icon { width: 32px; height: 32px; }
  .done h2 { font-size: 24px; margin: 0 0 8px; }
  .done p { margin: 0 auto; max-width: 30em; color: var(--brand-ink-2); }
  .help { margin: 32px 0 0; font-size: 14px; color: var(--brand-ink-2); text-align: center; }
  @media (min-width: 900px) {
    .top { max-width: 720px; padding-top: 40px; }
    main { max-width: 720px; padding-top: 48px; }
    h1 { font-size: 44px; }
    .lead { font-size: 18px; }
    .doc { padding: 24px 28px; }
  }
  @media (prefers-reduced-motion: reduce) { .send { transition: none; } }
`

export function brandMark(theme: OrgTheme): string {
  const light = theme.logo?.light ?? null
  const dark = theme.logo?.dark ?? null
  const shown = light ?? dark
  if (!shown) return `<span class="brand-name">${escapeHtml(theme.name)}</span>`
  const image = `<img class="logo" src="${escapeHtml(shown)}" alt="${escapeHtml(theme.name)}" height="28">`
  if (!dark || dark === shown) return image
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="${escapeHtml(dark)}">${image}</picture>`
}

function frame(title: string, body: string, theme: OrgTheme): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
<style>${themeStyle(theme)}</style>
<style>${styles}</style>
</head>
<body>
<header class="top">${brandMark(theme)}</header>
<main>
${body}
</main>
</body>
</html>`
}

function documentCard(row: DocumentRow, link: string, open: boolean): string {
  const { label, tone } = status(row)
  const sent = isSent(row)
  const action = `/public/admission/${escapeHtml(link)}/documents/${escapeHtml(row.key)}`
  const accept = 'image/jpeg,image/png,image/webp,application/pdf'
  const pick = sent
    ? `<label class="pick quiet">Trocar arquivo<input name="file" type="file" accept="${accept}" required aria-label="${escapeHtml(`Trocar o arquivo: ${row.name}`)}"></label>`
    : `<label class="pick">${icons.camera}<span>Tirar foto ou escolher arquivo</span><input name="file" type="file" accept="${accept}" required aria-label="${escapeHtml(`Enviar: ${row.name}`)}"></label>`
  const form = open
    ? `<form method="post" action="${action}" enctype="multipart/form-data">
        ${pick}
        <p class="chosen">Arquivo escolhido. Confira e envie.</p>
        <button class="send" type="submit">Enviar ${escapeHtml(row.name)}</button>
      </form>`
    : ''
  return `<li class="doc ${tone}">
    <div class="head">${mark[tone]}<div><h2>${escapeHtml(row.name)}</h2><p class="state">${escapeHtml(label)}</p></div></div>
    ${form}
  </li>`
}

export const cpfScript = `document.querySelectorAll('form.cpf').forEach(function (form) {
  var input = form.querySelector('input'), error = form.querySelector('.field-error')
  function digits(v) { return v.replace(/\\D/g, '').slice(0, 11) }
  function mask(v) { var x = digits(v), out = ''; for (var k = 0; k < x.length; k++) { if (k === 3 || k === 6) out += '.'; if (k === 9) out += '-'; out += x[k] } return out }
  function valid(x) { if (x.length !== 11 || /^(\\d)\\1{10}$/.test(x)) return false; for (var t = 9; t < 11; t++) { var sum = 0; for (var k = 0; k < t; k++) sum += Number(x[k]) * (t + 1 - k); var rest = (sum * 10) % 11; if (rest === 10) rest = 0; if (rest !== Number(x[t])) return false } return true }
  input.addEventListener('input', function () { input.value = mask(input.value); error.hidden = true; input.removeAttribute('aria-invalid') })
  form.addEventListener('submit', function (event) { if (!valid(digits(input.value))) { event.preventDefault(); error.hidden = false; input.setAttribute('aria-invalid', 'true'); input.focus() } })
})`

export const cpfScriptHash = `sha256-${createHash('sha256').update(cpfScript).digest('base64')}`

const cpfError = 'Confira o número: ele não parece um CPF válido.'

function cpfCard(
  state: { tail: string | null } | 'missing',
  link: string,
  open: boolean,
  invalid: boolean,
): string {
  if (state !== 'missing') {
    const masked = state.tail ? `•••.•••.•••-${state.tail} · enviado` : 'Enviado'
    return `<li class="doc ok">
    <div class="head">${mark.ok}<div><h2>Número do CPF</h2><p class="state">${escapeHtml(masked)}</p></div></div>
  </li>`
  }
  const form = open
    ? `<form class="typed cpf" method="post" action="/public/admission/${escapeHtml(link)}/cpf" novalidate>
        <label class="number" for="cpf-number">CPF</label>
        <input id="cpf-number" name="cpf" type="text" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="000.000.000-00" aria-describedby="cpf-error"${invalid ? ' aria-invalid="true"' : ''}>
        <p class="field-error" id="cpf-error" aria-live="polite"${invalid ? '' : ' hidden'}>${cpfError}</p>
        <button class="send" type="submit">Enviar número do CPF</button>
      </form>`
    : ''
  return `<li class="doc todo">
    <div class="head">${mark.todo}<div><h2>Número do CPF</h2><p class="state">Falta informar</p></div></div>
    ${form}
  </li>`
}

export function renderLinkPage(
  page: LinkPage,
  options: { link: string; sent: string | null; error: string | null; timeZone: string; theme: OrgTheme },
): string {
  const { theme } = options
  const numberCount = page.cpfNumber ? 1 : 0
  const total = page.documents.length + numberCount
  const numberReceived = page.cpfNumber !== null && page.cpfNumber !== 'missing'
  const done = page.documents.filter(isSent).length + (numberReceived ? 1 : 0)
  const required = page.documents.filter((row) => row.required)
  const allRequiredSent =
    page.cpfNumber !== 'missing' &&
    required.every(isSent) &&
    !page.documents.some((row) => row.status === 'refused')
  const sentRow = options.sent ? page.documents.find((row) => row.key === options.sent) : undefined
  const numberSent = options.sent === CPF_NUMBER && numberReceived
  const cpfInvalid = options.error === 'cpf'
  const flash =
    options.error && !cpfInvalid
      ? `<p class="flash warn" role="alert"><span class="badge redo">${icons.alert}</span><span>${escapeHtml(errors[options.error] ?? errors.file)}</span></p>`
      : numberSent
        ? `<p class="flash" role="status"><span class="badge ok">${icons.check}</span><span>Número do CPF: recebemos. Obrigado!</span></p>`
        : sentRow
          ? sentRow.status === 'refused'
            ? `<p class="flash warn" role="status"><span class="badge redo">${icons.alert}</span><span>${escapeHtml(`${sentRow.name}: ${sentRow.issue ?? 'envie de novo'}`)}</span></p>`
            : `<p class="flash" role="status"><span class="badge ok">${icons.check}</span><span>${escapeHtml(`${sentRow.name}: recebemos. Obrigado!`)}</span></p>`
          : ''
  const due = page.dueDate ? ` até ${escapeHtml(dayLabel(page.dueDate, options.timeZone))}` : ''
  const name = escapeHtml(page.firstName)
  const percent = total === 0 ? 0 : Math.round((done / total) * 100)
  const doneBlock = !page.open
    ? `<section class="done" aria-labelledby="done-title"><span class="badge ok">${icons.check}</span><h2 id="done-title" class="display">Tudo certo, ${name}</h2><p>Recebemos os seus documentos e o time de Gente está conferindo. Se precisar de algo, avisamos você.</p></section>`
    : allRequiredSent
      ? `<section class="done" aria-labelledby="done-title"><span class="badge ok">${icons.check}</span><h2 id="done-title" class="display">Você enviou tudo o que faltava</h2><p>O time de Gente vai conferir e avisa se precisar trocar algum arquivo.</p></section>`
      : ''
  const lead = page.open
    ? `Falta pouco para o seu primeiro dia. Envie os documentos abaixo${due}. Uma foto nítida do documento inteiro ou um PDF já basta.`
    : 'Que bom ter você conosco. Agora é com o time de Gente.'
  const body = `
  <h1 class="display">Boas-vindas, ${name}</h1>
  <p class="lead">${lead}</p>
  <div class="progress">
    <p>${done} de ${total} enviados</p>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="Documentos enviados"><i style="width:${percent}%"></i></div>
  </div>
  ${flash}
  ${doneBlock}
  <ul>
  ${page.cpfNumber ? cpfCard(page.cpfNumber, options.link, page.open, cpfInvalid) : ''}
  ${page.documents.map((row) => documentCard(row, options.link, page.open)).join('\n')}
  </ul>
  <p class="help">Alguma dúvida? Responda a mensagem em que este link chegou e o time de Gente ajuda você.</p>
  ${page.cpfNumber === 'missing' && page.open ? `<script>${cpfScript}</script>` : ''}`
  return frame(`Documentos da sua admissão: ${theme.name}`, body, theme)
}

export function renderClosedPage(message: string, theme: OrgTheme): string {
  return frame(
    `Documentos da sua admissão: ${theme.name}`,
    `<section class="done"><span class="badge review">${icons.clock}</span><p>${escapeHtml(message)}</p></section>`,
    theme,
  )
}
