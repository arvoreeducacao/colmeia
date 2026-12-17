import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedOut } from '../../app/test-render.js'
import { ApiError } from '../../api/fetch-json.js'
import {
  type ApplyStep,
  ApplyView,
  clearAnswerError,
  clearError,
  type DetailErrors,
  type Details,
  emptyDetails,
  failureMessage,
  formatClock,
  formatSize,
  resumeKind,
  toApplication,
  validateDetails,
} from './apply-page.js'
import {
  examplePage,
  exampleAssessment,
  exampleOpening,
  type OpeningAssessment,
  type PublicOpening,
} from './careers-client.js'
import { feature } from './feature.js'

const data = exampleOpening('sdr-junior') as PublicOpening
const assessment = exampleAssessment('sdr-junior') as OpeningAssessment
const filled: Details = {
  name: 'Pessoa Exemplo',
  email: 'pessoa@example.com',
  phone: '',
  city: 'Rio de Janeiro',
  linkedin: '',
  resume: 'Dois anos em vendas por telefone',
  resumeFile: null,
  heardFrom: null,
  referredBy: '',
  answers: {},
}

const render = (
  props: {
    step?: ApplyStep
    details?: Details
    answer?: string
    errors?: DetailErrors
    failure?: string | null
    responseDays?: number | null
  } = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ApplyView
        opening={data.opening}
        companyName={data.companyName}
        assessment={assessment}
        responseDays={props.responseDays === undefined ? 2 : props.responseDays}
        initialStep={props.step}
        initialDetails={props.details}
        initialAnswer={props.answer}
        initialErrors={props.errors}
        initialFailure={props.failure}
        onSubmit={async () => {}}
      />
    </MemoryRouter>,
  )

describe('apply helpers', () => {
  it('asks for name, a valid e-mail and the résumé, and a phone with area code when given', () => {
    expect(Object.keys(validateDetails(emptyDetails)).sort()).toEqual(['email', 'name', 'resume'])
    expect(validateDetails({ ...filled, email: 'pessoa@' }).email).toBe(
      'Escreva um e-mail válido, como nome@exemplo.com.',
    )
    expect(validateDetails({ ...filled, phone: '1234' }).phone).toBe('Escreva o telefone com DDD.')
    expect(validateDetails({ ...filled, phone: '(21) 99999-0000' })).toEqual({})
    expect(validateDetails(filled)).toEqual({})
  })

  it('trims the application and sends empty optional fields as null', () => {
    expect(toApplication({ ...filled, name: '  Pessoa Exemplo ', city: '  ' }, '  Minha resposta ')).toEqual({
      name: 'Pessoa Exemplo',
      email: 'pessoa@example.com',
      phone: null,
      city: null,
      linkedinUrl: null,
      resumeText: 'Dois anos em vendas por telefone',
      resumePdf: null,
      resumeDocx: null,
      heardFrom: null,
      referredBy: null,
      answers: [],
      assessmentAnswer: 'Minha resposta',
    })
  })

  it('takes a PDF in place of the pasted resume, and a LinkedIn address only from linkedin.com', () => {
    const pdf = {
      ...filled,
      resume: '',
      resumeFile: { name: 'cv.pdf', size: 2048, data: 'JVBERi0=', kind: 'pdf' as const },
    }
    expect(validateDetails(pdf)).toEqual({})
    expect(validateDetails({ ...filled, linkedin: 'linkedin.com/in/pessoa' })).toEqual({})
    expect(validateDetails({ ...filled, linkedin: 'https://exemplo.com/pessoa' }).linkedin).toContain(
      'linkedin.com/in/seu-nome',
    )
    expect(toApplication({ ...pdf, linkedin: ' linkedin.com/in/pessoa ' }, 'Ok')).toMatchObject({
      resumeText: '',
      resumePdf: 'JVBERi0=',
      linkedinUrl: 'linkedin.com/in/pessoa',
    })
    expect(
      toApplication(
        {
          ...filled,
          resume: '',
          heardFrom: 'referral',
          referredBy: ' Ana ',
          resumeFile: { name: 'cv.docx', size: 10, data: 'UEsDBA==', kind: 'docx' },
        },
        'Ok',
      ),
    ).toMatchObject({ resumePdf: null, resumeDocx: 'UEsDBA==', heardFrom: 'referral', referredBy: 'Ana' })
    expect(resumeKind({ name: 'CV.DOCX', type: '' })).toBe('docx')
    expect(resumeKind({ name: 'cv.pdf', type: 'application/pdf' })).toBe('pdf')
    expect(formatSize(2048)).toBe('2 KB')
    expect(formatSize(3.4 * 1024 * 1024)).toBe('3,4 MB')
  })

  it('asks the required questions of the opening and sends only the answered ones', () => {
    const questions = assessment.questions
    const errors = validateDetails(filled, questions)
    expect(errors).toEqual({ answers: { 'school-sales': 'Responda esta pergunta.' } })
    expect(clearAnswerError(errors, 'school-sales')).toEqual({})
    const answered = { ...filled, answers: { 'school-sales': 'Sim', start: '  ' } }
    expect(validateDetails(answered, questions)).toEqual({})
    expect(toApplication(answered, 'Ok', questions).answers).toEqual([
      { questionId: 'school-sales', answer: 'Sim' },
    ])
  })

  it('drops the error of a field once the candidate edits it', () => {
    const errors: DetailErrors = { name: 'Escreva seu nome.', email: 'Escreva um e-mail válido.' }
    expect(clearError(errors, 'name')).toEqual({ email: 'Escreva um e-mail válido.' })
    expect(clearError(errors, 'city')).toBe(errors)
  })

  it('explains a refused, closed or failed submission', () => {
    expect(failureMessage(new ApiError(400, '/x'))).toBe('Confira seus dados e tente de novo.')
    expect(failureMessage(new ApiError(404, '/x'))).toContain('Esta vaga fechou')
    expect(failureMessage(new Error('offline'))).toContain('Sua resposta continua aqui')
  })

  it('formats the test clock in minutes and seconds', () => {
    expect(formatClock(0)).toBe('00:00')
    expect(formatClock(702.6)).toBe('11:42')
    expect(formatClock(1200)).toBe('20:00')
    expect(formatClock(-5)).toBe('00:00')
  })
})

describe('apply page', () => {
  it('starts with the candidate details and a summary of the opening', () => {
    const html = render()
    expect(html).toContain('<p class="cp-apply-title">SDR Júnior</p>')
    expect(html).toContain('<li class="e-chip e-chip-line">R$ 2.000 + comissão</li>')
    expect(html).toContain('<li class="e-chip e-chip-line">Híbrido · Rio de Janeiro</li>')
    expect(html).toMatch(/<li class="cp-step current" aria-current="step">.*Seus dados<\/li>/)
    expect(html).toContain('Pronto: a gente responde em até 2 dias')
    expect(html).toContain('>Seus dados</h1>')
    expect(html).toMatch(/<label class="cp-label" for="[^"]+">E-mail<\/label>/)
    expect(html).toMatch(/autocomplete="email"/i)
    expect(html).toContain('com o time de Gente da Colmeia Exemplo para esta seleção')
    expect(html).toContain('Continuar para a prova')
    expect(html).toContain('href="/careers/sdr-junior"')
  })

  it('offers the PDF upload, LinkedIn and the questions of the opening', () => {
    const html = render()
    expect(html).toContain('LinkedIn (opcional)')
    expect(html).toContain('Escolher arquivo')
    expect(html).toContain('PDF ou Word (.docx) de até 5 MB. A IA lê o arquivo na triagem.')
    expect(html).toContain('accept=".pdf,.docx,')
    expect(html).toContain('Como soube da vaga (opcional)')
    expect(html).not.toContain('Quem te indicou (opcional)')
    expect(render({ details: { ...filled, heardFrom: 'referral' } })).toContain('Quem te indicou (opcional)')
    expect(toApplication({ ...filled, heardFrom: 'linkedin', referredBy: 'Ana' }, 'Ok').referredBy).toBeNull()
    expect(html).toContain('Perguntas da vaga')
    expect(html).toContain('Você já vendeu para escolas?')
    expect(html).toContain('Quando você poderia começar? (opcional)')
    const withFile = render({
      details: {
        ...filled,
        resumeFile: { name: 'curriculo.pdf', size: 2048, data: 'JVBERi0=', kind: 'pdf' },
      },
    })
    expect(withFile).toContain('curriculo.pdf')
    expect(withFile).not.toContain('Escolher arquivo')
  })

  it('marks fields with errors and ties the message to the field', () => {
    const html = render({ errors: { email: 'Escreva um e-mail válido, como nome@exemplo.com.' } })
    const field = html.match(/<input[^>]*type="email"[^>]*>/)?.[0] ?? ''
    expect(field).toContain('class="e-control e-control-lg e-input"')
    expect(field).toContain('aria-invalid="true"')
    const ids = (field.match(/aria-describedby="([^"]+)"/)?.[1] ?? '').split(' ')
    expect(ids).toHaveLength(2)
    expect(html).toMatch(
      new RegExp(`<span id="${ids[1]}" class="e-field-error"><svg[^]*?</svg>Escreva um e-mail válido`),
    )
  })

  it('shows the case with the answer counter and the clock', () => {
    const html = render({ step: 'case', details: filled, answer: 'Oi, tudo bem?' })
    expect(html).toContain('>O caso</h1>')
    expect(html).toContain('escreva a mensagem de WhatsApp que você mandaria hoje')
    expect(html).toMatch(/<textarea[^>]*maxLength="600"/i)
    expect(html).toContain('13 de 600')
    expect(html).toContain('<span class="e-visually-hidden">Tempo da prova: </span>00:00 de 20:00')
    expect(html).toContain('Pode usar IA')
    expect(html).toMatch(/<li class="cp-step done">.*Seus dados<\/li>/)
    expect(html).toMatch(/<li class="cp-step current" aria-current="step">.*Prova: um caso curto<\/li>/)
    expect(html).toContain('Voltar aos seus dados')
    expect(html).toContain('Enviar minha resposta')
  })

  it('keeps the answer and explains a failed submission', () => {
    const html = render({
      step: 'case',
      details: filled,
      answer: 'Resposta',
      failure: 'Confira seus dados e tente de novo.',
    })
    expect(html).toContain('role="alert">Confira seus dados e tente de novo.</p>')
    expect(html).toContain('>Resposta</textarea>')
  })

  it('confirms the application with the reply time and the e-mail', () => {
    const html = render({ step: 'done', details: filled })
    expect(html).toContain('>Recebemos sua candidatura</h1>')
    expect(html).toContain('A gente responde em até 2 dias, em pessoa@example.com.')
    expect(html).not.toContain('aria-current="step"')
    expect(html).toContain('href="/careers"')
  })

  it('confirms without a reply time when the page has none', () => {
    const html = render({ step: 'done', details: filled, responseDays: null })
    expect(html).toContain('A resposta chega em pessoa@example.com.')
    expect(html).toContain('Pronto: a gente responde por e-mail')
  })

  it('opens from the opening page', () => {
    expect(examplePage().content.responseDays).toBe(2)
    const html = renderSignedOut('/careers/sdr-junior/apply', [feature])
    expect(html).toContain('Carregando')
  })
})
