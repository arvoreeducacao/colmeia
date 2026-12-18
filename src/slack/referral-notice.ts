import type { CoreStore } from '../core/store.js'
import type { ReferralNews } from '../recruiting/referrals/service.js'
import type { SlackDirect } from './web-api.js'

const lower = (name: string) =>
  name.replace(
    /^(\p{Lu})(\p{Ll}+)(?=\s|$)/u,
    (_, first: string, rest: string) => `${first.toLocaleLowerCase('pt-BR')}${rest}`,
  )

const day = (iso: string) => {
  const [, month, date] = iso.slice(0, 10).split('-')
  return `${date}/${month}`
}

export const referralText = (news: ReferralNews, url: string): string => {
  const who = `*${news.candidateName}*, que você indicou para *${news.openingTitle}*,`
  if (news.kind === 'hired') {
    return [
      `A contratação de *${news.candidateName}*, que você indicou para *${news.openingTitle}*, foi fechada. Obrigado por trazer gente boa.`,
      '_Você recebe estes avisos porque indicou a pessoa._',
    ].join('\n')
  }
  if (news.kind === 'stopped') {
    return [
      `${who} parou na etapa ${lower(news.stage)} em ${day(news.at)}.${news.feedbackSent ? ' A pessoa recebeu um retorno da Colmeia.' : ''}`,
      'Obrigado pela indicação.',
    ].join('\n')
  }
  return [`${who} passou para a etapa ${lower(news.stage)}.`, `<${url}|Ver as minhas indicações>`].join('\n')
}

export function createReferralNotice(deps: {
  core: Pick<CoreStore, 'getPerson'>
  direct: SlackDirect
  baseUrl: string
}) {
  return async (news: ReferralNews): Promise<boolean> => {
    const referrer = await deps.core.getPerson(news.referrerId)
    if (!referrer || referrer.status === 'offboarded') return false
    const userId = await deps.direct.userByEmail(referrer.workEmail.toLowerCase())
    if (!userId) return false
    await deps.direct.direct(userId, { text: referralText(news, `${deps.baseUrl}/me/referrals`) })
    return true
  }
}
