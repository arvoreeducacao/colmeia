import { defaultEmailPlan, defaultTrackTypeId, type LessonKind, type Track, type Unit } from '../content.js'
import { buildOrg, type Org } from './org.js'
import type { LessonContent } from './types.js'
import { accountLessons } from './units/account.js'
import { dataLessons } from './units/data.js'
import { emailLessons } from './units/email.js'
import { incidentLessons } from './units/incident.js'
import { whatsappLessons } from './units/whatsapp.js'

type CatalogLesson = { key: string; kind: LessonKind; title: string; tip: string }

type CatalogUnit = {
  id: string
  title: string
  icon: string
  framing: Unit['framing']
  content: (org: Org) => LessonContent[]
  lessons: CatalogLesson[]
}

const catalog: CatalogUnit[] = [
  {
    id: 'email',
    title: 'E-mail que morde',
    icon: 'envelope-simple',
    framing: 'scam',
    content: emailLessons,
    lessons: [
      {
        key: 'email-sender',
        kind: 'judge',
        title: 'Quem mandou de verdade',
        tip: 'Leia o endereço depois do @. O nome em cima qualquer um escreve.',
      },
      {
        key: 'email-urgency',
        kind: 'choice',
        title: 'Pressa é pista',
        tip: 'Prazo de horas e ameaça de bloqueio servem para você não pensar.',
      },
      {
        key: 'email-link',
        kind: 'spot',
        title: 'Link e login falso',
        tip: 'Antes de clicar, veja para onde o link leva. Senha, só no endereço que você já conhece.',
      },
      {
        key: 'email-attachment',
        kind: 'spot',
        title: 'Anexo perigoso',
        tip: 'Anexo que você não esperava, .html, .zip ou .exe: não abra, pergunte antes.',
      },
      {
        key: 'email-challenge',
        kind: 'challenge',
        title: 'Desafio do dia',
        tip: 'Tudo junto: remetente, pressa, link e anexo.',
      },
      {
        key: 'email-trophy',
        kind: 'trophy',
        title: 'Troféu do e-mail',
        tip: 'Uma revisão curta para fechar a unidade.',
      },
    ],
  },
  {
    id: 'whatsapp',
    title: 'WhatsApp e ligação',
    icon: 'chat-circle-dots',
    framing: 'scam',
    content: whatsappLessons,
    lessons: [
      {
        key: 'whatsapp-boss',
        kind: 'chat',
        title: 'A liderança no número novo',
        tip: 'Número novo pedindo favor com pressa: confirme pelo número antigo ou ao vivo.',
      },
      {
        key: 'whatsapp-support',
        kind: 'judge',
        title: 'O falso suporte',
        tip: 'Suporte de verdade não liga pedindo senha, código ou para instalar programa.',
      },
      {
        key: 'whatsapp-code',
        kind: 'chat',
        title: 'Código por SMS',
        tip: 'Código que chegou no seu celular é só seu. Ninguém precisa dele, nem quem diz ser da empresa.',
      },
      {
        key: 'whatsapp-challenge',
        kind: 'challenge',
        title: 'Desafio do dia',
        tip: 'Mensagens, ligações e códigos misturados.',
      },
      {
        key: 'whatsapp-trophy',
        kind: 'trophy',
        title: 'Troféu do WhatsApp',
        tip: 'Uma revisão curta para fechar a unidade.',
      },
    ],
  },
  {
    id: 'account',
    title: 'Sua conta, sua chave',
    icon: 'password',
    framing: 'scam',
    content: accountLessons,
    lessons: [
      {
        key: 'account-password',
        kind: 'choice',
        title: 'Senha que aguenta',
        tip: 'Frase longa, uma senha para cada lugar, guardada num gerenciador de senhas.',
      },
      {
        key: 'account-2fa',
        kind: 'choice',
        title: 'O código de 2 fatores',
        tip: 'Aprovou um acesso que não pediu? Recuse e avise. O código é a última porta.',
      },
      {
        key: 'account-it',
        kind: 'chat',
        title: 'O falso time de tecnologia',
        tip: 'O time de tecnologia nunca pede sua senha. Nem por e-mail, nem por chat, nem por telefone.',
      },
      {
        key: 'account-challenge',
        kind: 'challenge',
        title: 'Desafio do dia',
        tip: 'Senha, código e pedidos falsos do time de tecnologia.',
      },
      {
        key: 'account-trophy',
        kind: 'trophy',
        title: 'Troféu da conta',
        tip: 'Uma revisão curta para fechar a unidade.',
      },
    ],
  },
  {
    id: 'data',
    title: 'Dado é de gente',
    icon: 'student',
    framing: 'privacy',
    content: dataLessons,
    lessons: [
      {
        key: 'data-personal',
        kind: 'choice',
        title: 'O que é dado pessoal',
        tip: 'Tudo que aponta para uma pessoa é dado pessoal: nome, foto, voz, e-mail, código do aluno.',
      },
      {
        key: 'data-children',
        kind: 'judge',
        title: 'Dado de criança',
        tip: 'Aluno quase sempre é criança ou adolescente. Dado de saúde e dado de criança pedem o dobro de cuidado.',
      },
      {
        key: 'data-minimum',
        kind: 'spot',
        title: 'Só o necessário',
        tip: 'Mande só as colunas e só para as pessoas que a tarefa pede. Cópia aberta e print com nome expõem gente.',
      },
      {
        key: 'data-storage',
        kind: 'choice',
        title: 'Onde o dado mora',
        tip: 'Compartilhe com a pessoa, não com link aberto. Nada em conta pessoal ou IA de fora. Acabou a tarefa, apague a cópia.',
      },
      {
        key: 'data-challenge',
        kind: 'challenge',
        title: 'Desafio do dia',
        tip: 'Dado pessoal, dado de criança e compartilhamento misturados.',
      },
      {
        key: 'data-trophy',
        kind: 'trophy',
        title: 'Troféu dos dados',
        tip: 'Uma revisão curta para fechar a unidade.',
      },
    ],
  },
  {
    id: 'incident',
    title: 'Quando pedem, quando vaza',
    icon: 'siren',
    framing: 'privacy',
    content: incidentLessons,
    lessons: [
      {
        key: 'incident-request',
        kind: 'chat',
        title: 'O titular pediu',
        tip: 'Pedido para ver, corrigir ou apagar dados vai para o canal de privacidade. Acolha e encaminhe, não decida sozinho.',
      },
      {
        key: 'incident-fake-guardian',
        kind: 'chat',
        title: 'O falso responsável',
        tip: 'O código do aluno vai só para o contato do cadastro ou para um professor cadastrado da escola dele. Número novo não prova quem é.',
      },
      {
        key: 'incident-wrong-recipient',
        kind: 'choice',
        title: 'Mandei para a pessoa errada',
        tip: 'Errou o envio? Avise o canal de privacidade na hora. Esconder é o que transforma um erro em problema.',
      },
      {
        key: 'incident-lost-device',
        kind: 'choice',
        title: 'Perdi o notebook',
        tip: 'Perdeu notebook ou celular com dados da empresa? Avise a segurança antes de procurar.',
      },
      {
        key: 'incident-challenge',
        kind: 'challenge',
        title: 'Desafio do dia',
        tip: 'Pedidos, enganos e perdas misturados.',
      },
      {
        key: 'incident-trophy',
        kind: 'trophy',
        title: 'Troféu da LGPD',
        tip: 'A última revisão da trilha.',
      },
    ],
  },
]

export const securityTrackId = 'security'

export function securityTrack(org: Org): Track {
  return {
    id: securityTrackId,
    title: 'Segurança',
    required: true,
    audience: { kind: 'everyone' },
    type: defaultTrackTypeId,
    emailPlan: defaultEmailPlan,
    units: catalog.map((unit) => {
      const content = new Map(unit.content(org).map((lesson) => [lesson.key, lesson.questions]))
      return {
        id: unit.id,
        title: unit.title,
        icon: unit.icon,
        framing: unit.framing,
        steps: unit.lessons.map((lesson) => {
          const questions = content.get(lesson.key)
          if (!questions) throw new Error(`missing content for lesson ${lesson.key}`)
          return { id: lesson.key, title: lesson.title, kind: lesson.kind, tip: lesson.tip, questions }
        }),
      }
    }),
  }
}

export type OrgConfig = { name?: string; domain?: string; reportEmail?: string; privacyEmail?: string }

export function orgFrom(config: OrgConfig = {}): Org {
  return buildOrg(
    config.name?.trim() || 'Sua Empresa',
    config.domain?.trim() || 'example.com',
    config.reportEmail,
    config.privacyEmail,
  )
}

export { buildOrg, type Org }
