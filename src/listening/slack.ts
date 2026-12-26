import type { SlackRequestHandler } from '../slack/door.js'
import type { SlackBlock, SlackMessage } from '../slack/web-api.js'
import { type ReportStatus, statusLabel } from './model.js'
import type { ListeningService } from './service.js'

export const LISTENING_PREFIX = 'listening:'

const shortDate = (iso: string) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`

const joinNames = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export type FollowView = {
  protocol: string
  status: ReportStatus
  receivedOn: string
  content: string
  messages: { author: 'reporter' | 'recipient'; text: string; at: string }[]
}

const withYesOf = (approvers: readonly string[]) =>
  approvers.length ? `, com o sim de ${approvers.join(' e ')}` : ''

export const listeningText = {
  intro: (names: readonly string[], pageUrl: string) =>
    `Este é o canal de escuta. O que você escrever nesta conversa, até enviar, vira um relato que só ${joinNames(names)} ${names.length > 1 ? 'leem' : 'lê'}. A liderança e quem administra a Colmeia não leem. Você escolhe se envia com o seu nome ou anônimo. Anônimo: a Colmeia não guarda quem enviou, mas esta conversa fica no seu Slack; para não deixar rastro, use a <${pageUrl}|página do canal de escuta>.`,
  onlyDirect:
    'Eu só recebo relatos por mensagem direta, por isso continuo por aqui. O que você escreveu no canal ainda aparece lá. Se quiser, apague.',
  ask: 'Conte o que aconteceu, quando, onde e quem estava envolvido. Pode escrever em mais de uma mensagem.',
  exclude: 'Se o relato envolve alguém que recebe, escolha quem não deve ler:',
  hide: (name: string) => `Não mostrar para ${name}`,
  show: (name: string) => `Mostrar para ${name}`,
  hidden: (names: readonly string[]) => `Não vai para: ${joinNames(names)}.`,
  sendAnonymous: 'Enviar anônimo',
  sendIdentified: 'Enviar com meu nome',
  cancel: 'Cancelar',
  noted: 'Anotei. Pode escrever mais ou escolher como enviar.',
  noRecipients: 'O canal de escuta ainda não tem quem receba os relatos. Procure o time de Gente.',
  keepOne: 'Deixe pelo menos uma pessoa para ler o relato.',
  expired: 'Este rascunho não existe mais. Se quiser fazer um relato, me escreva de novo.',
  cancelled: 'Cancelado. Nada foi enviado nem guardado.',
  sentSummary: 'Relato enviado.',
  sent: (identified: boolean, protocol: string, key: string, pageUrl: string) =>
    `${identified ? 'Relato enviado com o seu nome.' : 'Relato enviado sem o seu nome. A Colmeia não guarda quem enviou.'} Protocolo *${protocol}*, chave *${key}*. Guarde os dois: com eles você lê as respostas e acrescenta o que quiser, aqui (me mande o protocolo e a chave) ou na <${pageUrl}|página do canal de escuta>. Eu não consigo mostrar a chave de novo.`,
  notFound: 'Não achei um relato com esse protocolo e essa chave.',
  added: 'Acrescentei a sua mensagem ao relato.',
  followHint: 'Para acrescentar algo, mande o protocolo e a chave junto com o texto, numa mensagem só.',
  you: 'Você',
  them: 'Quem recebe',
  newReport: (protocol: string, url: string) =>
    `Chegou um relato novo no canal de escuta, protocolo *${protocol}*: <${url}|abrir na Colmeia>.`,
  newMessage: (protocol: string, url: string) =>
    `Chegou uma mensagem nova no relato *${protocol}*: <${url}|abrir na Colmeia>.`,
  answered: (protocol: string) =>
    `Há uma resposta no seu relato *${protocol}*. Para ler, me mande o protocolo e a chave.`,
  preparing: 'Esta parte do relato ainda está sendo preparada para você. Tente de novo mais tarde.',
  keyRegistered: (name: string, fingerprint: string) =>
    `${name} ativou a chave de leitura do canal de escuta. Impressão digital: ${fingerprint}. Se não foi essa pessoa, avise o time de Gente.`,
  keyReplaced: (name: string, fingerprint: string) =>
    `${name} trocou a chave de leitura do canal de escuta. Impressão digital nova: ${fingerprint}. Se não foi essa pessoa, avise o time de Gente.`,
  recoveryHolderChanged: (name: string, approvers: readonly string[]) =>
    `${name} passou a guardar o código de recuperação do canal de escuta${withYesOf(approvers)}. O código anterior deixou de valer.`,
  nowRecoveryHolder: (url: string) =>
    `Você passou a guardar o código de recuperação do canal de escuta. Gere o código na Colmeia: <${url}|abrir na Colmeia>.`,
  recoveryKeyChanged: (name: string, fingerprint: string) =>
    `${name} gerou o código de recuperação do canal de escuta. Impressão digital: ${fingerprint}.`,
  recoveryRequested: (name: string, fingerprint: string) =>
    `${name} pediu a recuperação do acesso ao canal de escuta. Impressão digital da chave nova: ${fingerprint}. Quem guarda o código de recuperação deve confirmar o pedido com a pessoa antes de liberar.`,
  recoveryDeclined: (holder: string) =>
    `${holder} recusou o seu pedido de recuperação do acesso ao canal de escuta. Fale com ${holder} e, se for o caso, faça um pedido novo.`,
  recoveryUsed: (name: string, holder: string, fingerprint: string) =>
    `O código de recuperação do canal de escuta foi usado por ${holder} para devolver o acesso a ${name}. Impressão digital da chave nova: ${fingerprint}. Se isso não era esperado, avise o time de Gente.`,
  nowRecipient: (url: string) =>
    `Você passou a receber os relatos do canal de escuta. Cada relato novo chega aqui como aviso, sem o conteúdo: <${url}|abrir na Colmeia>.`,
  noLongerRecipient: 'Você deixou de receber os relatos do canal de escuta.',
  recipientLeft: (name: string) => `${name} deixou de receber os relatos do canal de escuta.`,
  recipientEntered: (name: string, approvers: readonly string[]) =>
    `${name} passou a receber os relatos do canal de escuta${withYesOf(approvers)}.`,
  recipientAsked: (requester: string, name: string, url: string) =>
    `${requester} pediu para ${name} receber os relatos do canal de escuta. Só entra com o seu sim ou o de outra pessoa que já recebe: <${url}|responder na Colmeia>. Se ninguém responder em 7 dias, dois administradores podem decidir juntos.`,
  recipientAskedAdmins: (requester: string, name: string, url: string) =>
    `${requester} pediu para ${name} receber os relatos do canal de escuta. Ninguém recebe os relatos hoje, então o pedido precisa do sim de dois administradores: <${url}|responder na Colmeia>.`,
  recipientHalfApproved: (admin: string, name: string, url: string) =>
    `${admin}, da administração da Colmeia, aprovou que ${name} receba os relatos do canal de escuta. Falta o sim de outro administrador: <${url}|ver o pedido na Colmeia>.`,
  recipientRefused: (name: string) =>
    `O pedido para ${name} receber os relatos do canal de escuta não foi aceito.`,
  holderAsked: (requester: string, name: string, url: string) =>
    `${requester} pediu para ${name} guardar o código de recuperação do canal de escuta. Só vale com o seu sim ou o de outra pessoa que recebe os relatos: <${url}|responder na Colmeia>. Se ninguém responder em 7 dias, dois administradores podem decidir juntos.`,
  holderAskedAdmins: (requester: string, name: string, url: string) =>
    `${requester} pediu para ${name} guardar o código de recuperação do canal de escuta. Nenhuma outra pessoa recebe os relatos hoje, então o pedido precisa do sim de dois administradores: <${url}|responder na Colmeia>.`,
  holderHalfApproved: (admin: string, name: string, url: string) =>
    `${admin}, da administração da Colmeia, aprovou que ${name} guarde o código de recuperação do canal de escuta. Falta o sim de outro administrador: <${url}|ver o pedido na Colmeia>.`,
  holderRefused: (name: string) =>
    `O pedido para ${name} guardar o código de recuperação do canal de escuta não foi aceito.`,
}

export function intakeMessage(
  ref: string,
  recipients: readonly { id: string; name: string }[],
  excluded: readonly string[],
  pageUrl: string,
): SlackMessage {
  const button = (text: string, choice: string, style?: 'primary') => ({
    type: 'button',
    action_id: `listening_${choice.replace(/[^a-z0-9]/gi, '_')}`.slice(0, 255),
    text: { type: 'plain_text', text: text.slice(0, 75) },
    value: JSON.stringify({ ref, choice }),
    ...(style ? { style } : {}),
  })
  const names = recipients.map((recipient) => recipient.name)
  const hiddenNames = recipients.filter((recipient) => excluded.includes(recipient.id)).map((r) => r.name)
  const intro = listeningText.intro(names, pageUrl)
  const blocks: SlackBlock[] = [
    { type: 'section', text: { type: 'mrkdwn', text: intro } },
    { type: 'section', text: { type: 'mrkdwn', text: listeningText.ask } },
  ]
  if (recipients.length > 1) {
    blocks.push(
      { type: 'section', text: { type: 'mrkdwn', text: listeningText.exclude } },
      {
        type: 'actions',
        block_id: 'listening_exclude',
        elements: recipients
          .slice(0, 10)
          .map((recipient) =>
            button(
              excluded.includes(recipient.id)
                ? listeningText.show(recipient.name)
                : listeningText.hide(recipient.name),
              `exclude:${recipient.id}`,
            ),
          ),
      },
    )
    if (hiddenNames.length > 0)
      blocks.push({
        type: 'context',
        elements: [{ type: 'mrkdwn', text: listeningText.hidden(hiddenNames) }],
      })
  }
  blocks.push({
    type: 'actions',
    block_id: 'listening_send',
    elements: [
      button(listeningText.sendAnonymous, 'anonymous', 'primary'),
      button(listeningText.sendIdentified, 'identified'),
      button(listeningText.cancel, 'cancel'),
    ],
  })
  return { text: `${intro}\n\n${listeningText.ask}`, blocks }
}

export function followMessage(view: FollowView, added: boolean): SlackMessage {
  const lines = [
    ...(added ? [listeningText.added] : []),
    `Relato *${view.protocol}*, recebido em ${shortDate(view.receivedOn)}: ${statusLabel[view.status]}.`,
    ...view.messages.map(
      (message) =>
        `*${message.author === 'reporter' ? listeningText.you : listeningText.them}, ${shortDate(message.at)}:* ${message.text}`,
    ),
    listeningText.followHint,
  ]
  return { text: lines.join('\n\n') }
}

const intakeOf = (subjectRef: string) => subjectRef.slice(LISTENING_PREFIX.length)

export function createListeningSlackHandler(service: ListeningService): SlackRequestHandler {
  return {
    kind: 'report',
    prefix: LISTENING_PREFIX,
    start: (viewer, text) => service.slackStart(viewer, text),
    reply: (viewer, subjectRef, text) => service.slackReply(viewer, intakeOf(subjectRef), text),
    choose: (viewer, subjectRef, choice) => service.slackChoose(viewer, intakeOf(subjectRef), choice),
    async update() {
      return null
    },
    awaitingReply: (subjectRef) => service.awaitingReply(intakeOf(subjectRef)),
    failure: () => null,
    openPrivate: (slackUser) => service.openPrivate(slackUser),
  }
}
