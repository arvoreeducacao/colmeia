import type { LessonView, TrackPath } from './api.js'
import type { BuildItem, TrackBuild } from './build-api.js'
import { surveyQuestionsExample } from './survey-example.js'

const item = (
  id: string,
  kind: BuildItem['kind'],
  title: string,
  day: number,
  extra: Partial<BuildItem> = {},
): BuildItem => ({
  id,
  kind,
  title,
  day,
  detail: null,
  questions: [],
  url: kind === 'track' || kind === 'survey' ? null : `https://drive.google.com/file/d/exemplo-${id}/view`,
  file: null,
  minutes: null,
  required: true,
  linkedTrackId: null,
  ...extra,
})

const items: BuildItem[] = [
  item('welcome', 'video', 'Boas-vindas da Débora', 1, { minutes: 6 }),
  item('who', 'video', 'Quem é quem nas lideranças', 1, { minutes: 14 }),
  item('guide', 'material', 'Guia da primeira semana', 1, {
    required: false,
    detail: 'O que fazer em cada dia e com quem falar.',
  }),
  item('safety', 'track', 'Segurança', 2, { linkedTrackId: 'security' }),
  item('how-to', 'material', 'Como pedir férias, equipamento e acesso', 3, { required: false }),
  item('areas', 'video', 'Conhecendo as áreas', 5, { minutes: 22, required: false }),
  item('month', 'video', 'Como a sua evolução é acompanhada', 20, { minutes: 11 }),
  item('week-survey', 'survey', 'Pesquisa da integração', 5, { questions: surveyQuestionsExample }),
]

export const buildExample: TrackBuild = {
  id: 'onboarding-da-empresa',
  title: 'Onboarding da empresa',
  type: 'onboarding',
  required: true,
  dueOn: null,
  audience: { kind: 'newcomers', since: '2027-01-04' },
  draft: true,
  uploads: true,
  people: 2,
  items,
  linkable: [{ id: 'leading-conversations', title: 'Liderar conversas' }],
}

const pathOf = (states: TrackPath['units'][number]['lessons'][number]['state'][]): TrackPath => ({
  id: buildExample.id,
  title: buildExample.title,
  type: buildExample.type,
  required: true,
  dueOn: null,
  order: 'free',
  done: states.filter((state, index) => state === 'done' && items[index]?.required).length,
  total: items.filter((entry) => entry.required).length,
  completed: false,
  completedOn: null,
  units: [
    {
      id: 'content',
      title: 'Conteúdos',
      icon: null,
      lessons: items.map((entry, index) => ({
        id: entry.id,
        title: entry.title,
        kind: entry.kind,
        cases: 0,
        minutes: entry.minutes,
        day: entry.day,
        required: entry.required,
        linkedTrackId: entry.linkedTrackId,
        opensOn: states[index] === 'locked' ? (entry.day === 5 ? '2027-01-15' : '2027-01-30') : null,
        state: states[index] ?? 'open',
      })),
    },
  ],
})

export const freeTrackExample = pathOf(['done', 'now', 'open', 'done', 'open', 'locked', 'locked', 'locked'])

export const previewExample = pathOf(['now', 'open', 'open', 'open', 'open', 'open', 'open', 'open'])

export function previewLessonExample(lessonId: string): LessonView {
  const found = items.find((entry) => entry.id === lessonId) ?? (items[0] as BuildItem)
  return {
    track: { id: buildExample.id, title: buildExample.title },
    unit: { id: 'content', title: 'Conteúdos', number: 1, framing: 'scam' },
    lesson: {
      id: found.id,
      title: found.title,
      kind: found.kind,
      tip: found.detail,
      questions: [],
      video:
        found.kind === 'video'
          ? {
              minutes: found.minutes ?? 1,
              captions: false,
              url: found.url,
              materials: [],
              confirmations: [],
            }
          : null,
      material: found.kind === 'material' ? { url: found.url ?? '' } : null,
      linkedTrackId: found.linkedTrackId,
      survey: found.kind === 'survey' ? { questions: found.questions } : null,
    },
    done: false,
    contacts: { report: null, privacy: null },
  }
}
