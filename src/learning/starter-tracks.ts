import { defaultEmailPlan, defaultTrackTypeId, type Track } from './content.js'
import { danger, safe } from './curriculum/build.js'
import { type Org, securityTrack } from './curriculum/index.js'

const teamMember = 'Pessoa do time'

export const leadingTrack: Track = {
  id: 'leading-conversations',
  title: 'Liderar conversas',
  required: false,
  audience: { kind: 'leaders' },
  type: defaultTrackTypeId,
  emailPlan: defaultEmailPlan,
  units: [
    {
      id: 'feedback',
      title: 'Feedback',
      icon: 'chats-circle',
      framing: 'scam',
      steps: [
        {
          id: 'hard-feedback',
          title: 'Dar um feedback difícil',
          kind: 'chat',
          tip: 'Reconheça o que a pessoa sente antes de explicar o seu lado.',
          questions: [
            {
              id: 'in-public',
              kind: 'chat',
              prompt: 'O que você responde?',
              card: {
                channel: 'whatsapp',
                contactName: teamMember,
                messages: [
                  { from: 'them', text: 'Achei injusto você falar da minha meta na frente do time.' },
                ],
              },
              options: [
                'Era só um exemplo, não leve para o lado pessoal.',
                'Você tem razão. Vamos falar disso a sós agora?',
                'A meta é a mesma para todo mundo.',
              ],
              answer: 1,
              clues: [
                safe(
                  1,
                  'Reconhecer o erro e levar a conversa para um lugar reservado abre espaço para ouvir.',
                ),
              ],
              hint: {
                ask: 'Por onde eu começo?',
                reply: ['Antes de explicar, mostre que entendeu o que a pessoa sentiu.'],
              },
            },
            {
              id: 'recognition',
              kind: 'chat',
              prompt: 'O que você responde?',
              card: {
                channel: 'whatsapp',
                contactName: teamMember,
                messages: [
                  { from: 'them', text: 'Eu me esforcei muito nessa entrega e ninguém reconheceu.' },
                ],
              },
              options: [
                'Faz parte do trabalho.',
                'Me conta o que deu mais trabalho. Quero entender e reconhecer isso.',
                'Na próxima, eu reconheço.',
              ],
              answer: 1,
              clues: [safe(1, 'Perguntar antes de responder mostra que o esforço foi visto.')],
              hint: {
                ask: 'Devo explicar por que ninguém reconheceu?',
                reply: ['Primeiro escute. A explicação pode vir depois, se ainda fizer falta.'],
              },
            },
          ],
        },
        {
          id: 'useful-feedback',
          title: 'Feedback que ajuda',
          kind: 'choice',
          tip: 'Fato, momento e próximo passo.',
          questions: [
            {
              id: 'specific',
              kind: 'choice',
              prompt: 'Qual feedback ajuda mais?',
              options: [
                'Você precisa ser mais proativo.',
                'Na reunião de ontem, você viu o problema e não falou. Da próxima vez, traga na hora.',
                'Está tudo ótimo, continue assim.',
              ],
              answer: 1,
              clues: [
                danger(1, 'Um adjetivo solto não diz o que mudar.'),
                safe(2, 'Fato, momento e próximo passo: a pessoa sabe exatamente o que mudar.'),
              ],
              hint: {
                ask: 'Como deixo o feedback claro?',
                reply: ['Diga o que aconteceu, quando aconteceu e o que você espera da próxima vez.'],
              },
            },
          ],
        },
      ],
    },
  ],
}

export function starterTracks(org: Org): Track[] {
  return [securityTrack(org), leadingTrack]
}
