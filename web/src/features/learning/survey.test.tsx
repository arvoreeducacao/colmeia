import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { SurveyValues } from './api.js'
import { buildExample, previewLessonExample } from './build-example.js'
import { draftOf, ItemForm, readItem } from './item-form.js'
import { LessonRunner } from './lesson-page.js'
import { surveyReportSchema, surveyThemesSchema } from './survey-api.js'
import { surveyQuestionsExample, surveyReportExample, surveyThemesExample } from './survey-example.js'
import { missingScores, SurveyLesson } from './survey-lesson.js'
import { SurveyReportView } from './survey-page.js'
import { pendingText, scoreLines, surveyCsv, surveySummary, textLines } from './survey-view.js'

const inRouter = (element: React.ReactElement) => renderToStaticMarkup(<MemoryRouter>{element}</MemoryRouter>)
const today = '2026-12-22'
const view = previewLessonExample('week-survey')
const scores: SurveyValues = { q1: 5, q2: 4, q3: 3, q4: 2 }

const page = (report = surveyReportExample) =>
  inRouter(
    <SurveyReportView
      report={report}
      themes={{ status: 'ready', data: surveyThemesExample }}
      today={today}
      onRemind={async () => ({ sent: 0, failed: 0 })}
    />,
  )

describe('answering the survey', () => {
  it('warns that the answers carry the name before the first question', () => {
    const html = inRouter(
      <SurveyLesson view={view} questions={surveyQuestionsExample} backTo="/" onFinish={() => {}} />,
    )
    expect(html).toContain('As suas respostas levam o seu nome. Só o time de Gente lê.')
    expect(html.indexOf('levam o seu nome')).toBeLessThan(html.indexOf('Eu sabia o que ia acontecer'))
    expect(html).toContain('Dê uma nota em cada frase para enviar.')
  })

  it('needs every score and leaves the text optional', () => {
    expect(missingScores(surveyQuestionsExample, { q1: 5, q5: 'More time' })).toBe(3)
    expect(missingScores(surveyQuestionsExample, scores)).toBe(0)
  })

  it('says so when the person already answered', () => {
    const html = inRouter(<LessonRunner view={{ ...view, done: true }} />)
    expect(html).toContain('Você já respondeu esta pesquisa')
    expect(html).not.toContain('Enviar respostas')
  })
})

describe('the survey in the track', () => {
  it('starts with the suggested questions on day 5 and keeps the ids of the saved ones', () => {
    const draft = draftOf('survey', null)
    expect(draft).toMatchObject({ title: 'Pesquisa da integração', day: '5', required: true })
    const added = readItem(draft, true)
    expect('input' in added && added.input).toMatchObject({
      kind: 'survey',
      day: 5,
      questions: [
        { text: 'Eu sabia o que ia acontecer em cada dia', kind: 'score' },
        {},
        {},
        {},
        { kind: 'text' },
      ],
    })
    const saved = buildExample.items.find((item) => item.kind === 'survey') ?? null
    const edited = readItem(draftOf('survey', saved), true)
    expect('input' in edited && edited.input.kind === 'survey' && edited.input.questions[0]?.id).toBe('q1')
  })

  it('does not take an empty question', () => {
    const draft = draftOf('survey', null)
    const reading = readItem({ ...draft, questions: [{ key: 'new-x', text: ' ', kind: 'text' }] }, true)
    expect('problems' in reading && Object.keys(reading.problems)).toEqual(['questions'])
  })

  it('shows the questions and no address in the form', () => {
    const html = inRouter(
      <ItemForm
        kind="survey"
        item={null}
        dated
        tracks={[]}
        save={async () => {}}
        remove={async () => {}}
        onClose={() => {}}
      />,
    )
    expect(html).toContain('Adicionar pergunta')
    expect(html).toContain('Nota de 1 a 5')
    expect(html).not.toContain('Link do')
  })
})

describe('the report', () => {
  it('parses the examples with the contract', () => {
    expect(surveyReportSchema.parse(surveyReportExample)).toEqual(surveyReportExample)
    expect(surveyThemesSchema.parse(surveyThemesExample)).toEqual(surveyThemesExample)
  })

  it('counts the high scores and the mean of each question', () => {
    const line = scoreLines(surveyReportExample)[3]
    expect(line).toMatchObject({ count: 6, high: 4 })
    expect(line?.mean).toBeCloseTo(23 / 6)
    expect(textLines(surveyReportExample)[0]?.answers).toHaveLength(5)
    expect(surveySummary(surveyReportExample)).toBe(
      '6 das 8 pessoas que receberam a pesquisa responderam. Média de 4,4 de 5.',
    )
  })

  it('shows the scores, the first texts with their names and who has not answered', () => {
    const html = page()
    expect(html).toContain('5 de 6 deram 4 ou 5')
    expect(html).toContain('Ana Reis, dezembro')
    expect(html).toContain('Ver as 5 respostas')
    expect(html).not.toContain('Téo Lins')
    expect(html).toContain('Citado por 2 pessoas.')
    expect(html).toContain('Lembrar as 2 pessoas')
  })

  it('reads before anyone answers', () => {
    const html = page({ ...surveyReportExample, answers: [], pending: [] })
    expect(html).toContain('Ninguém recebeu a pesquisa ainda.')
    expect(html).not.toContain('Média de')
    expect(html).not.toContain('Lembrar')
  })

  it('says when each person received it and was reminded', () => {
    const person = { personId: 'a', name: 'Ana', openedOn: '2026-12-19', remindedOn: null }
    expect(pendingText(person, today)).toBe('Recebeu há 3 dias')
    expect(pendingText({ ...person, openedOn: null }, today)).toBe('A pesquisa está aberta')
    expect(pendingText({ ...person, remindedOn: today }, today)).toBe('Lembrete enviado hoje')
    expect(pendingText({ ...person, remindedOn: '2026-12-20' }, today)).toContain('20 de dez')
  })

  it('downloads one line per person, with no formula from a text', () => {
    const [first, ...rest] = surveyReportExample.answers
    if (!first) throw new Error('no example')
    const csv = surveyCsv({
      ...surveyReportExample,
      answers: [{ ...first, values: { ...first.values, q5: '=1+1' } }, ...rest],
    })
    expect(csv.split('\r\n')).toHaveLength(8)
    expect(csv).toContain("Ana Reis,2026-12-18,5,5,5,4,'=1+1")
  })
})
