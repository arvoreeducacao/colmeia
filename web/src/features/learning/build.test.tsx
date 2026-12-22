import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { trackBuildSchema } from './build-api.js'
import { buildExample, freeTrackExample, previewLessonExample } from './build-example.js'
import { audienceText, BuildView } from './build-page.js'
import { emailBoardExample } from './emails-example.js'
import { embedUrl } from './embed.js'
import { mineExample, overviewExample, trackTypesExample } from './example-data.js'
import { freeSummary } from './free-track.js'
import { draftOf, ItemForm, readItem } from './item-form.js'
import { MyTracksView } from './my-tracks-page.js'
import { ReadingLesson } from './reading-lesson.js'
import { byStage } from './stages.js'
import { audienceOf, detailsProblems, TrackForm } from './track-form.js'
import { TracksOverview } from './tracks-page.js'
import { VideoLesson } from './video-lesson.js'

const inRouter = (element: React.ReactElement) => renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)

const nothing = async () => {}

const page = (build = buildExample) =>
  inRouter(
    <BuildView
      build={build}
      types={trackTypesExample}
      board={emailBoardExample}
      onAdd={() => {}}
      onEdit={() => {}}
      onMove={() => {}}
      onDetails={() => {}}
      onPublish={nothing}
      onDiscard={nothing}
    />,
  )

describe('video addresses', () => {
  it('turns the known players into an embedded address', () => {
    expect(embedUrl('https://www.youtube.com/watch?v=abcDEF12345&t=3')).toBe(
      'https://www.youtube-nocookie.com/embed/abcDEF12345',
    )
    expect(embedUrl('https://youtu.be/abcDEF12345')).toBe(
      'https://www.youtube-nocookie.com/embed/abcDEF12345',
    )
    expect(embedUrl('https://drive.google.com/file/d/1AbCdEfGhIjK/view?usp=sharing')).toBe(
      'https://drive.google.com/file/d/1AbCdEfGhIjK/preview',
    )
    expect(embedUrl('https://vimeo.com/123456789/0abc12def3')).toBe(
      'https://player.vimeo.com/video/123456789?h=0abc12def3',
    )
    expect(embedUrl('https://www.loom.com/share/0123456789abcdef0123')).toBe(
      'https://www.loom.com/embed/0123456789abcdef0123',
    )
  })

  it('embeds nothing else', () => {
    for (const address of [
      'http://youtu.be/abcDEF12345',
      'https://example.com/video.mp4',
      'https://youtube.com.example.com/watch?v=abcDEF12345',
      'https://drive.google.com/drive/folders/1AbCdEfGhIjK',
      'https://www.youtube.com/watch?v="><script>',
      'nope',
    ]) {
      expect(embedUrl(address)).toBeNull()
    }
  })
})

describe('building a track', () => {
  it('groups the contents of an onboarding by the days since the start', () => {
    expect(
      byStage('onboarding', buildExample.items).map((group) => [group.stage, group.items.length]),
    ).toEqual([
      ['first_day', 3],
      ['first_week', 4],
      ['first_month', 1],
    ])
    expect(byStage('development', buildExample.items).map((group) => group.stage)).toEqual(['any'])
    expect(byStage('development', [])).toEqual([])
  })

  it('shows the draft with what can be added and who takes it', () => {
    expect(trackBuildSchema.parse(buildExample)).toEqual(buildExample)
    const html = page()
    expect(html).toContain('8 conteúdos em rascunho. Só o time de Gente vê esta versão.')
    expect(html).toContain('Primeira semana')
    expect(html).toContain('Vídeo · 14 min · obrigatório')
    expect(html).toContain('Trilha que já existe · obrigatória')
    expect(html).toContain('Dia 20')
    expect(html).toContain('href="/tracks/onboarding-da-empresa/preview"')
    expect(html).toContain('>Publicar</button>')
    expect(html).toContain('Excluir rascunho')
    expect(html).toContain('Quem chega à empresa. Entra quem começar a partir de 4 de janeiro de 2027.')
  })

  it('has no publish nor discard once it is live, and waits for the first content', () => {
    const live = page({ ...buildExample, draft: false })
    expect(live).toContain('8 conteúdos para 2 pessoas. O que você muda aqui já vale para todos.')
    expect(live).not.toContain('>Publicar</button>')
    expect(live).not.toContain('Excluir rascunho')
    const empty = page({ ...buildExample, items: [], linkable: [] })
    expect(empty).toContain('Adicione o primeiro conteúdo para publicar.')
    expect(empty).toContain('Todas as trilhas publicadas já estão aqui.')
    expect(empty).not.toContain('/preview')
  })

  it('names the teams and positions of the audience', () => {
    expect(audienceText({ kind: 'teams', teamIds: ['team-sales'] }, emailBoardExample)).toBe('Vendas')
    expect(audienceText({ kind: 'positions', positionIds: ['position-sdr'] }, emailBoardExample)).toBe('SDR')
    expect(audienceText({ kind: 'everyone' }, emailBoardExample)).toBe('Todo mundo.')
  })

  it('lists the draft apart from the published ones', () => {
    const html = inRouter(<TracksOverview tracks={overviewExample} types={trackTypesExample} />)
    expect(html).toContain('Rascunho · 8 conteúdos')
    expect(html).toContain('Ainda não publicada')
    expect(html).toContain('href="/tracks/onboarding-da-empresa/build"')
  })
})

describe('the forms', () => {
  it('starts a track as an onboarding for who arrives and keeps the e-mail editor at hand', () => {
    const html = inRouter(
      <TrackForm
        initial={null}
        types={trackTypesExample}
        board={emailBoardExample}
        save={nothing}
        onClose={() => {}}
      />,
    )
    expect(html).toContain('Os dias contam a partir da data de início de cada pessoa.')
    expect(html).toContain('Criar um tipo')
    expect(html).toContain('Criar e montar')
    expect(html).toContain('Prazo (opcional)')
    expect(html).toContain('href="/tracks/new"')
  })

  it('checks the name, the new type and the chosen teams', () => {
    const details = {
      title: ' ',
      type: 'onboarding',
      required: true,
      dueOn: null,
      audience: { kind: 'everyone' as const },
    }
    expect(Object.keys(detailsProblems(details, null))).toEqual(['title'])
    expect(Object.keys(detailsProblems({ ...details, title: 'A' }, ''))).toEqual(['type'])
    expect(
      Object.keys(
        detailsProblems({ ...details, title: 'A', audience: { kind: 'teams', teamIds: [] } }, null),
      ),
    ).toEqual(['audience'])
    expect(audienceOf('newcomers', null, '2027-01-04')).toEqual({ kind: 'newcomers', since: '2027-01-04' })
    expect(audienceOf('newcomers', { kind: 'newcomers', since: '2026-01-01' }, '2027-01-04')).toEqual({
      kind: 'newcomers',
      since: '2026-01-01',
    })
  })

  it('reads a video, a material and a track', () => {
    const video = {
      ...draftOf('video', null),
      url: ' https://youtu.be/abcDEF12345 ',
      title: ' Oi ',
      minutes: '6',
    }
    expect(readItem(video, true)).toEqual({
      input: {
        kind: 'video',
        title: 'Oi',
        url: 'https://youtu.be/abcDEF12345',
        minutes: 6,
        day: 1,
        required: true,
      },
    })
    expect(
      readItem({ ...draftOf('material', null), url: 'https://example.com/a', title: 'Guia' }, false),
    ).toEqual({
      input: { kind: 'material', title: 'Guia', url: 'https://example.com/a', required: false },
    })
    expect(readItem({ ...draftOf('track', null), trackId: 'security', day: '2' }, true)).toEqual({
      input: { kind: 'track', trackId: 'security', day: 2, required: true },
    })
  })

  it('says what is missing in each field', () => {
    const wrong = readItem({ ...draftOf('video', null), url: 'http://a.com', minutes: '0', day: '121' }, true)
    expect('problems' in wrong && Object.keys(wrong.problems).sort()).toEqual([
      'day',
      'minutes',
      'title',
      'url',
    ])
    expect(readItem(draftOf('track', null), false)).toEqual({ problems: { track: 'Escolha uma trilha.' } })
  })

  it('takes an uploaded video in place of a link', () => {
    const file = 'uploads/videos/0d5f7c1e-0000-4000-8000-000000000001.mp4'
    const base = { ...draftOf('video', null), title: 'Boas-vindas', minutes: '3', source: 'file' as const }
    expect(readItem(base, false)).toEqual({ problems: { file: 'Escolha o vídeo.' } })
    expect(readItem({ ...base, file }, false)).toEqual({
      input: { required: true, title: 'Boas-vindas', file, kind: 'video', minutes: 3 },
    })
    const form = (uploads: boolean, stored: string | null = null) =>
      inRouter(
        <ItemForm
          kind="video"
          item={
            stored
              ? { ...(buildExample.items[0] as (typeof buildExample.items)[number]), url: null, file: stored }
              : null
          }
          dated={false}
          tracks={[]}
          uploads={uploads}
          save={nothing}
          remove={nothing}
          onClose={() => {}}
        />,
      )
    expect(form(false)).not.toContain('Arquivo')
    expect(form(true)).toContain('Arquivo')
    expect(form(true)).toContain('Link do vídeo')
    expect(form(true, file)).toContain('Vídeo guardado na Colmeia')
  })

  it('offers to remove only what is already in the track', () => {
    const form = (item: (typeof buildExample.items)[number] | null) =>
      inRouter(
        <ItemForm
          kind="video"
          item={item}
          dated
          tracks={[]}
          save={nothing}
          remove={nothing}
          onClose={() => {}}
        />,
      )
    expect(form(null)).not.toContain('Remover')
    expect(form(buildExample.items[0] ?? null)).toContain('Remover')
  })
})

describe('the track as the person sees it', () => {
  it('lists what is open, what is done and when the rest opens', () => {
    const html = inRouter(<MyTracksView mine={mineExample} requestedId={freeTrackExample.id} />)
    expect(html).toContain('A Colmeia registra o tempo que você passa em cada conteúdo.')
    expect(html).toContain('2 de 5 obrigatórios concluídos')
    expect(html).toContain('href="/me/tracks/onboarding-da-empresa/lessons/who"')
    expect(html).toContain('href="/me/tracks?track=security"')
    expect(html).toContain('Abre em 15 de janeiro de 2027')
    expect(html).not.toContain('lessons/areas"')
    expect(freeSummary({ ...freeTrackExample, completed: true })).toBe('Trilha concluída')
  })

  it('plays a linked video here, or opens it outside', () => {
    const view = previewLessonExample('welcome')
    const video = view.lesson.video
    if (!video) throw new Error('missing video')
    const show = (url: string, onFinish?: () => void) =>
      inRouter(
        <VideoLesson
          view={view}
          video={{ ...video, url }}
          confirmed={[]}
          onConfirm={() => {}}
          onFinish={onFinish}
        />,
      )
    const inside = show('https://youtu.be/abcDEF12345', () => {})
    expect(inside).toContain('<iframe')
    expect(inside).toContain('src="https://www.youtube-nocookie.com/embed/abcDEF12345"')
    expect(inside).toContain('>Concluir</button>')
    expect(inside).not.toContain('Para concluir, confirme')
    const outside = show('https://example.com/video')
    expect(outside).not.toContain('<iframe')
    expect(outside).toContain('Este vídeo abre em outra aba.')
    expect(outside).not.toContain('>Concluir</button>')
  })

  it('opens a material and concludes it', () => {
    const view = previewLessonExample('guide')
    const html = inRouter(
      <ReadingLesson
        view={view}
        url={view.lesson.material?.url ?? ''}
        backTo="/me/tracks"
        onFinish={() => {}}
      />,
    )
    expect(html).toContain('Abrir o material')
    expect(html).toContain('drive.google.com')
    expect(html).toContain('>Concluir</button>')
  })
})
