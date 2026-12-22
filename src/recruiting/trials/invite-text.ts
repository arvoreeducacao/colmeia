import type { TrialKind } from '../../flows/types.js'
import { firstName } from '../context.js'
import { formatLocal, type WorkingHours } from '../slots.js'

export type InviteLocale = 'pt' | 'en'

export type InviteFacts = {
  kind: TrialKind
  name: string
  openingTitle: string
  stageName: string
  locale: InviteLocale
  format: 'live' | 'home'
  scheduledAt: string | null
  expiresAt: string
  link: string | null
}

const hints: Record<TrialKind, string> = {
  sales_call:
    'É uma ligação de até 10 minutos com um cliente simulado por IA, feita no navegador. Use fone e microfone num lugar silencioso.',
  coding: 'É um problema de código para resolver no navegador, trabalhando com agentes de IA.',
}

export function formatEnglish(iso: string, hours: Pick<WorkingHours, 'utcOffsetMinutes'>): string {
  const local = new Date(Date.parse(iso) + hours.utcOffsetMinutes * 60_000)
  const day = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' })
  const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
  return `${day.format(local)} at ${time.format(local).replace(/\s/g, ' ')} (Brasília time)`
}

function englishInvite(facts: InviteFacts, hours: WorkingHours): string {
  const when = facts.scheduledAt ? formatEnglish(facts.scheduledAt, hours) : null
  return [
    `Hi, ${firstName(facts.name)}!`,
    when
      ? `Your coding interview for ${facts.openingTitle} is set for ${when}.`
      : `The next step for ${facts.openingTitle} is the coding interview.`,
    'You solve a coding problem in the browser, working with AI agents.',
    when
      ? `At that time, open ${facts.link ? 'the link below' : 'the link we already sent you'}. Until then, it has your prep space.`
      : facts.format === 'live'
        ? `We will be on a call with you. Agree on a time with us by ${formatEnglish(facts.expiresAt, hours)} and open ${facts.link ? 'the link below' : 'the link we already sent you'} when the call starts. Until then, it has your prep space.`
        : `Do it by ${formatEnglish(facts.expiresAt, hours)}${facts.link ? '.' : ', with the link we already sent you.'}`,
    ...(when && facts.format === 'live' ? ['We will be on a call with you.'] : []),
    ...(facts.link ? [`Link: ${facts.link}`] : []),
  ].join(' ')
}

export function inviteText(facts: InviteFacts, hours: WorkingHours): string {
  if (facts.locale === 'en') return englishInvite(facts, hours)
  const greeting = `Oi, ${firstName(facts.name)}!`
  if (facts.scheduledAt) {
    return [
      greeting,
      `A etapa ${facts.stageName} da vaga ${facts.openingTitle} está marcada para ${formatLocal(facts.scheduledAt, hours)}, no horário de Brasília.`,
      hints[facts.kind],
      ...(facts.format === 'live' ? ['Vamos estar com você numa chamada.'] : []),
      `Nesse horário, abra o link ${facts.link ? 'abaixo' : 'que já enviamos'}. Até lá, ele mostra o preparo.`,
      ...(facts.link ? [`Link: ${facts.link}`] : []),
    ].join(' ')
  }
  if (facts.format === 'live') {
    return [
      greeting,
      `A próxima etapa da vaga ${facts.openingTitle} é a ${facts.stageName}.`,
      hints[facts.kind],
      'Vamos estar com você numa chamada.',
      `Combine um horário com a gente até ${formatLocal(facts.expiresAt, hours)} e abra o link ${facts.link ? 'abaixo' : 'que já enviamos'} quando a chamada começar. Até lá, ele mostra o preparo.`,
      ...(facts.link ? [`Link: ${facts.link}`] : []),
    ].join(' ')
  }
  const deadline = `Faça até ${formatLocal(facts.expiresAt, hours)}`
  return `${greeting} A próxima etapa da vaga ${facts.openingTitle} é a ${facts.stageName}. ${hints[facts.kind]} ${
    facts.link ? `${deadline} por este link: ${facts.link}` : `${deadline}, pelo mesmo link que já enviamos.`
  }`
}
