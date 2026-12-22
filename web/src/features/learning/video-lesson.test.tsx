import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { type LessonView, lessonSchema } from './api.js'
import { LessonRunner } from './lesson-page.js'
import { resumeAt, VideoLesson } from './video-lesson.js'

const view: LessonView = lessonSchema.parse({
  track: { id: 'conduct', title: 'Conduta' },
  unit: { id: 'training', title: 'Treinamento', number: 1, framing: 'privacy' },
  lesson: {
    id: 'class',
    title: 'Aula',
    kind: 'video',
    tip: null,
    questions: [],
    video: {
      minutes: 28,
      captions: true,
      materials: [
        { id: 'support', title: 'Material', detail: null, url: null },
        { id: 'channel', title: 'Canal', detail: null, url: '/public/listening' },
      ],
      confirmations: [{ id: 'watched', text: 'Assisti até o final.' }],
    },
  },
  contacts: { report: null, privacy: null },
})

const render = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('video lesson', () => {
  it('shows the video, the captions, the materials and the confirmation', () => {
    const html = render(<LessonRunner view={view} />)
    expect(html).toContain('src="/api/learning/tracks/conduct/lessons/class/files/video"')
    expect(html).toContain('src="/api/learning/tracks/conduct/lessons/class/files/captions"')
    expect(html).toContain('href="/api/learning/tracks/conduct/lessons/class/files/support"')
    expect(html).toContain('href="/public/listening"')
    expect(html).toContain('Vídeo de 28 min')
    expect(html).toContain('Marque as confirmações para concluir.')
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Concluir/)
  })

  it('lets the person finish after every confirmation', () => {
    const video = view.lesson.video
    if (!video) throw new Error('no video')
    const html = render(
      <VideoLesson
        view={view}
        video={video}
        confirmed={['watched']}
        onConfirm={() => undefined}
        onFinish={() => undefined}
      />,
    )
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Concluir/)
    expect(html).not.toContain('Marque as confirmações')
  })

  it('ends without the first try score', () => {
    const done = {
      track: {
        id: 'conduct',
        title: 'Conduta',
        required: true,
        done: 1,
        total: 1,
        completed: true,
        units: [],
      },
      trackCompleted: true,
      streakDays: 1,
      next: null,
    }
    const html = render(<LessonRunner view={view} initialSaving={{ status: 'done', done }} />)
    expect(html).toContain('Você concluiu a trilha Conduta.')
    expect(html).not.toContain('Acertos de primeira')
  })

  it('goes back to where the person stopped, but not to the very end', () => {
    expect(resumeAt(300, 1665)).toBe(300)
    expect(resumeAt(1660, 1665)).toBe(0)
    expect(resumeAt(0, 1665)).toBe(0)
  })
})
