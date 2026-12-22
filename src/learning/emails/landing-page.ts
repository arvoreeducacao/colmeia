import { escapeHtml } from './scenarios.js'
import type { Landing } from './service.js'

const text = {
  title: 'Essa era uma isca de treino',
  lede: 'Fique tranquilo: isto é um treino interno autorizado, não um golpe de verdade. Ninguém foi prejudicado e nada seu foi exposto. A ideia é reconhecer as pistas antes do próximo e-mail.',
  clues: 'Onde estavam as pistas',
  retrain: 'Refazer a lição',
  report: 'Reportar esta isca',
  reported: 'Você reportou esta isca. Obrigado, isso conta a seu favor.',
  fakeNote:
    'Esta é a página falsa que a isca abriria. Os campos são de enfeite: nada do que você digitar sai do seu aparelho.',
  email: 'E-mail',
  password: 'Senha',
  enter: 'Entrar (veja o que acontece)',
  invalidTitle: 'Link inválido',
  invalidText: 'Este link não corresponde a nenhuma isca ativa.',
}

const style = `*{box-sizing:border-box}body{margin:0;font-family:var(--brand-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);background:var(--brand-bg,#f4f4f2);color:var(--brand-ink,#1c1d22);line-height:1.5}main{max-width:560px;margin:0 auto;padding:32px 16px}.card{background:var(--brand-surface,#fff);border:1px solid var(--brand-line,#e4e4e0);border-radius:var(--brand-radius-sheet,14px);padding:24px}h1{font-family:var(--brand-font-display,inherit);font-size:22px;margin:0 0 8px}p{margin:0 0 14px}.muted{color:var(--brand-ink-2,#45464d)}h2{font-size:14px;margin:18px 0 8px}ol{margin:0 0 18px;padding-left:20px}li{margin-bottom:8px}a.cta,button{display:inline-block;font:600 15px var(--brand-font,system-ui,sans-serif);border-radius:var(--brand-radius-control,10px);padding:12px 18px;text-decoration:none;border:1px solid var(--brand-action,#26326b);cursor:pointer}a.cta{background:var(--brand-action,#26326b);color:var(--brand-on-action,#fff)}button{background:var(--brand-surface,#fff);color:var(--brand-action-text,#26326b)}hr{border:none;border-top:1px solid var(--brand-line,#e4e4e0);margin:22px 0}.fake{background:var(--brand-bg,#f4f4f2);border-radius:var(--brand-radius,10px);padding:14px;margin-top:16px}label{display:block;font-size:13px;margin:8px 0 4px}input{width:100%;font:15px var(--brand-font,system-ui,sans-serif);padding:10px;border:1px solid var(--brand-line,#c4c4bf);border-radius:var(--brand-radius-small,8px);background:var(--brand-surface,#fff);color:var(--brand-ink,#1c1d22)}.fake button{margin-top:12px}:focus-visible{outline:3px solid var(--brand-action-text,#26326b);outline-offset:2px}`

function page(body: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escapeHtml(text.title)}</title><style>${style}</style></head><body><main><div class="card">${body}</div></main></body></html>`
}

export function invalidLandingPage(): string {
  return page(`<h1>${escapeHtml(text.invalidTitle)}</h1><p class="muted">${escapeHtml(text.invalidText)}</p>`)
}

export function landingPage(landing: Landing, actionBase: string): string {
  const clues = landing.scenario
    ? `<h2>${escapeHtml(text.clues)}</h2><ol>${landing.scenario.clues
        .map((clue) => `<li><strong>${escapeHtml(clue.where)}.</strong> ${escapeHtml(clue.text)}</li>`)
        .join('')}</ol>`
    : ''
  const retrain = landing.retrainUrl
    ? `<p><a class="cta" href="${escapeHtml(landing.retrainUrl)}">${escapeHtml(text.retrain)}</a></p>`
    : ''
  const actions = landing.reported
    ? `<p role="status">${escapeHtml(text.reported)}</p>`
    : `<form method="post" action="${escapeHtml(actionBase)}/report"><button type="submit">${escapeHtml(text.report)}</button></form><div class="fake"><p class="muted">${escapeHtml(text.fakeNote)}</p><form method="post" action="${escapeHtml(actionBase)}/submit"><label for="fake-email">${escapeHtml(text.email)}</label><input id="fake-email" type="email" autocomplete="off"><label for="fake-password">${escapeHtml(text.password)}</label><input id="fake-password" type="password" autocomplete="off"><button type="submit">${escapeHtml(text.enter)}</button></form></div>`
  return page(
    `<h1>${escapeHtml(text.title)}</h1><p class="muted">${escapeHtml(text.lede)}</p>${clues}${retrain}<hr>${actions}`,
  )
}
