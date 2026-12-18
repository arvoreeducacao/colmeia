import type { CoreStore } from '../core/store.js'
import type { LeaderNews } from '../recruiting/leader-news.js'
import type { SlackDirect } from './web-api.js'

const lower = (name: string) =>
  name.replace(
    /^(\p{Lu})(\p{Ll}+)(?=\s|$)/u,
    (_, first: string, rest: string) => `${first.toLocaleLowerCase('pt-BR')}${rest}`,
  )

function nextOf(news: Extract<LeaderNews, { kind: 'interview_read' }>): string {
  if (news.nextIsLeader) return 'a conversa com você'
  return news.next ? lower(news.next) : 'a próxima etapa'
}

function suggestionOf(news: Extract<LeaderNews, { kind: 'interview_read' }>): string {
  const decider = news.decider === 'leader' ? 'e você decide' : 'e Gente decide'
  if (news.suggestion === 'advance') return `A IA sugere seguir para ${nextOf(news)}, ${decider}.`
  if (news.suggestion === 'reject') return `A IA sugere não seguir, ${decider}.`
  return `A IA não tem certeza, ${decider}.`
}

export const openingLeaderText = {
  read: (news: Extract<LeaderNews, { kind: 'interview_read' }>, url: string) =>
    [
      `A IA leu a ${lower(news.stage)} de *${news.candidateName}* para *${news.openingTitle}*.`,
      `${news.total > 0 ? `Mostrou ${news.met} dos ${news.total} requisitos. ` : ''}${suggestionOf(news)}`,
      `<${url}|Ler a entrevista na Colmeia>`,
      '_Você recebe este aviso porque lidera a vaga._',
    ].join('\n'),
  moved: (news: Extract<LeaderNews, { kind: 'moved_to_leader' }>, url: string) =>
    [
      `Gente passou *${news.candidateName}* para a ${lower(news.stage)} em *${news.openingTitle}*.${news.schedules ? ' A IA está marcando o horário.' : ''}`,
      `<${url}|Ver a vaga na Colmeia>`,
    ].join('\n'),
}

export function createOpeningLeaderNotice(deps: {
  core: Pick<CoreStore, 'getPerson'>
  direct: SlackDirect
  baseUrl: string
}) {
  return async (news: LeaderNews): Promise<boolean> => {
    const leader = await deps.core.getPerson(news.leaderId)
    if (!leader || leader.status === 'offboarded') return false
    const userId = await deps.direct.userByEmail(leader.workEmail.toLowerCase())
    if (!userId) return false
    const url = `${deps.baseUrl}/me/openings/${news.openingId}/applications/${news.applicationId}`
    const text =
      news.kind === 'interview_read'
        ? openingLeaderText.read(news, url)
        : openingLeaderText.moved(news, `${deps.baseUrl}/me/openings/${news.openingId}`)
    await deps.direct.direct(userId, { text })
    return true
  }
}
