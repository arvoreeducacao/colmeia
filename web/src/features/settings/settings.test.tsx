import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { flowAnchors, flowDefinitionSchema } from '../../../../src/flows/model.js'
import { defaultGuide, guideTitle } from '../../../../src/offboarding/script-guide.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { AgentsBody, LaunchRow } from './agents-page.js'
import { createTemplate, publishTemplate, SendError, saveDraft, testTemplate } from './api.js'
import {
  addStep,
  changeStep,
  dayText,
  definitionProblems,
  removeStep,
  sameDefinition,
  stepExtras,
  stepPhases,
  stepSummary,
} from './definition.js'
import {
  exampleTemplateIds,
  suggestionsExample,
  templateExample,
  templateListExample,
  testExample,
} from './example-data.js'
import { feature } from './feature.js'
import { exampleLaunches } from './launches-api.js'
import { messages } from './messages.js'
import { GuideHistory, guideHistory, guideState, withGuide } from './script-guides.js'
import { FlowTemplatesLoading, TemplateEditorLoading } from './settings-loading.js'
import { firstTemplate, TemplateNav } from './settings-page.js'
import { LEAVE_MS, SlackChannelsView } from './slack-channels.js'
import {
  addSlackChannel,
  exampleSlackChannels,
  removeSlackChannel,
  type SlackChannels,
  slackChannelsSchema,
} from './slack-channels-api.js'
import { StepList } from './step-editor.js'
import { TemplateEditorView, TestResults } from './template-editor.js'

const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
const actions = templateListExample().kinds.find((group) => group.kind === 'admission')?.actions ?? []

const inRouter = (node: React.ReactNode) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)

describe('settings', () => {
  it('shows the settings entry only to the people team and admins, with the flow templates tab', () => {
    const html = renderSignedIn('/settings/flows', peopleTeam, [feature])
    expect(html).toContain('href="/settings"')
    expect(html).toContain('<h1>Configurações</h1>')
    expect(html).toContain('href="/settings/flows"')
    expect(html).not.toContain('Conexões')
    const employee: Session = { ...fixtureSession, roles: ['employee'] }
    expect(renderSignedIn('/settings/flows', employee, [feature])).not.toContain('href="/settings"')
  })

  it('lists the templates by flow with the open requests and the empty flows', () => {
    const list = templateListExample()
    expect(firstTemplate(list)).toBe(exampleTemplateIds.clt)
    const html = renderToStaticMarkup(
      <TemplateNav list={list} selected={exampleTemplateIds.clt} onSelect={() => {}} />,
    )
    expect(html).toContain('Admissão')
    expect(html).toContain('aria-current="true"')
    expect(html).toContain('2 pedidos abertos')
    expect(html).toContain('>nenhum<')
  })

  it('says when each step happens counted from the anchor', () => {
    expect(dayText({ day: 0, until: false })).toBe('Dia 0')
    expect(dayText({ day: 4, until: false })).toBe('Dia 4')
    expect(dayText({ day: -1, until: true })).toBe('Até 1 dia antes')
    expect(dayText({ day: -30, until: true })).toBe('Até 30 dias antes')
    expect(dayText({ day: 10, until: true })).toBe('Até dia 10')
  })

  it('draws the steps with who does each one and where a person approves', () => {
    const definition = templateExample(exampleTemplateIds.clt).versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    const html = renderToStaticMarkup(
      <StepList
        steps={definition.steps}
        anchor={definition.anchor}
        actions={actions}
        open={null}
        onOpen={() => {}}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
      />,
    )
    expect(html).toContain('Cadastro da pessoa')
    expect(html).toContain('Até 30 dias antes')
    expect(html).toContain('Gente aprova')
    expect(html).toContain('pede 7 documentos')
    expect(html).toContain('marca 8 reuniões')
    expect(stepExtras({ collects: [], meetings: [] })).toEqual([])
  })

  it('groups the steps by phase in the order they happen, like the page the template makes', () => {
    const step = { owner: 'people_team' as const, approval: null }
    const groups = stepPhases([
      { ...step, key: 'late', day: 3 },
      { ...step, key: 'blank', day: Number.NaN },
      { ...step, key: 'far', day: -30 },
      { ...step, key: 'start', day: 0 },
      { ...step, key: 'near', day: -5 },
    ])
    expect(groups.map((group) => [group.phase, group.steps.map((item) => item.key)])).toEqual([
      ['before', ['far', 'near']],
      ['day_zero', ['start']],
      ['after', ['late', 'blank']],
    ])
    const definition = templateExample(exampleTemplateIds.clt).versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    const html = renderToStaticMarkup(
      <StepList
        steps={definition.steps}
        anchor="start_date"
        actions={actions}
        open={null}
        onOpen={() => {}}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
      />,
    )
    expect(html).toContain('Antes do primeiro dia')
    expect(html).not.toContain('<table')
    expect(stepSummary([{ ...step }, { owner: 'agent', approval: 'leader' }])).toEqual({
      total: 2,
      agent: 1,
      approval: 1,
    })
  })

  it('fills the area with one sentence and the next step when the template has no steps', () => {
    const html = renderToStaticMarkup(
      <StepList
        steps={[]}
        anchor="end_date"
        actions={actions}
        open={null}
        onOpen={() => {}}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
      />,
    )
    expect(html).toContain(messages.steps.empty)
    expect(html).toContain('Adicionar etapa')
  })

  it('opens the step form with the shared controls', () => {
    const definition = templateExample(exampleTemplateIds.clt).versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    const html = renderToStaticMarkup(
      <StepList
        steps={definition.steps}
        anchor={definition.anchor}
        actions={actions}
        open="record"
        onOpen={() => {}}
        onChange={() => {}}
        onRemove={() => {}}
        onAdd={() => {}}
      />,
    )
    expect(html).toContain('aria-expanded="true"')
    expect(html).toContain('Propor o cadastro')
    expect(html).toContain('Quem aprova')
    expect(html).toContain('Pode ser feita até esse dia')
    expect(html).not.toMatch(/<select(?![^>]*aria-hidden="true")|type="checkbox"/)
  })

  it('edits, adds and removes steps and keeps the definition valid for the server', () => {
    const definition = templateExample(exampleTemplateIds.offboarding).versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    const added = addStep(definition)
    expect(added.steps).toHaveLength(4)
    expect(added.steps.at(-1)?.key).toBe('step_4')
    expect(flowDefinitionSchema.safeParse(added).success).toBe(true)
    const agent = changeStep(added, 'step_4', { owner: 'agent' })
    expect(definitionProblems(agent)).toEqual(['step_4'])
    expect(definitionProblems(changeStep(agent, 'step_4', { owner: 'person' }))).toEqual([])
    expect(definitionProblems(changeStep(added, 'step_4', { day: 400 }))).toEqual(['step_4'])
    expect(removeStep(added, 'step_4').steps).toHaveLength(3)
  })

  it('names every anchor the model supports in the rules', () => {
    const base = templateExample(exampleTemplateIds.offboarding)
    for (const anchor of flowAnchors) {
      const latest = base.versions.at(-1)
      if (!latest) throw new Error('example template without versions')
      const template = { ...base, versions: [{ ...latest, definition: { ...latest.definition, anchor } }] }
      const html = inRouter(<TemplateEditorView template={template} actions={[]} onSaved={() => {}} />)
      expect(html).toContain(`<span class="e-select-value">${messages.rules.anchors[anchor]}</span>`)
    }
    expect(messages.rules.anchors.end_date).toBe('o último dia')
  })

  it('shows the version, the rules and the publish button of a template', () => {
    const html = inRouter(
      <TemplateEditorView
        template={templateExample(exampleTemplateIds.offboarding)}
        actions={[]}
        onSaved={() => {}}
      />,
    )
    expect(html).toContain('Rascunho v1, ainda não publicado')
    expect(html).toContain('A IA lê 4 documentos')
    expect(html).toContain('Testar nos últimos 4')
    expect(html).toContain('>Publicar v1</button>')
    expect(html).toContain('Começa quando chega')
    expect(html).toContain('Quem aprova o plano')
    expect(html).not.toContain('disabled=""')
    expect(html).toContain('value="Gente"')
    const published = inRouter(
      <TemplateEditorView
        template={templateExample(exampleTemplateIds.clt)}
        actions={actions}
        onSaved={() => {}}
      />,
    )
    expect(published).toContain('Publicada, v2')
    expect(published).toContain('Mude uma etapa para criar um rascunho.')
    expect(published).not.toContain('Publicar')
    expect(published).not.toContain('disabled=""')
  })

  it('lets the people team edit the text that guides the leader, with who changed it and the default', () => {
    const base = templateExample(exampleTemplateIds.offboarding)
    const version = base.versions[0]
    if (!version) throw new Error('example template without versions')
    const title = guideTitle('person')
    const changed = { by: 'helena', at: '2027-01-11T15:10:00.000Z' }
    const own = { title, body: 'Agradeça pelo tempo junto.', changed }
    const definition = { ...version.definition, documents: [...version.definition.documents, own] }
    const html = inRouter(
      <TemplateEditorView
        template={{ ...base, versions: [{ ...version, definition }], editors: { helena: 'Helena Braga' } }}
        actions={[]}
        onSaved={() => {}}
        focusDocument={title}
      />,
    )
    expect(html).toContain('A IA lê 4 documentos')
    expect(html).toContain('Mudado por Helena Braga em 11/01 às 12:10')
    expect(html.split('Agradeça pelo tempo junto.')).toHaveLength(2)
    expect(html).toContain('Texto padrão')
    expect(html.split('Voltar ao padrão')).toHaveLength(2)
    expect(html.split('Ver um exemplo')).toHaveLength(3)
    const back = withGuide(definition, definition.documents, 'person', defaultGuide(definition, 'person'))
    const restored = { ...definition, documents: back }
    expect(guideState(restored, definition, {}, 'person')).toBe(messages.guide.unsaved)
    expect(sameDefinition(restored, definition)).toBe(false)
    expect(withGuide(restored, [], 'person', defaultGuide(definition, 'person'))).toEqual(
      version.definition.documents,
    )
  })

  it('keeps the texts that came before, with who wrote each one', () => {
    const [version] = templateExample(exampleTemplateIds.offboarding).versions
    if (!version) throw new Error('example template without versions')
    const title = guideTitle('person')
    const changed = { by: 'helena', at: '2027-01-11T15:10:00.000Z' }
    const versionOf = (number: number, body?: string) => ({
      ...version,
      version: number,
      definition: { ...version.definition, documents: body ? [{ title, body, changed }] : [] },
    })
    const past = guideHistory(
      [versionOf(4, 'Terceiro'), versionOf(3, 'Segundo'), versionOf(2, 'Segundo'), versionOf(1)],
      'person',
    )
    expect(past.map((item) => item.body)).toEqual(['Segundo', defaultGuide(version.definition, 'person')])
    expect(guideHistory([versionOf(2, 'Segundo'), versionOf(1)], 'company')).toEqual([])
    const html = inRouter(<GuideHistory past={past} editors={{ helena: 'Helena Braga' }} onUse={() => {}} />)
    expect(html).toContain('Mudado por Helena Braga em 11/01 às 12:10')
    expect(html).toContain('Texto padrão')
    expect(html.split('Usar este texto')).toHaveLength(3)
  })

  it('keeps the guides out of the other flows', () => {
    const html = inRouter(
      <TemplateEditorView
        template={templateExample(exampleTemplateIds.clt)}
        actions={actions}
        onSaved={() => {}}
        focusDocument="x"
      />,
    )
    expect(html).not.toContain(guideTitle('person'))
  })

  it('opens the documents for editing when a link points to one', () => {
    const template = templateExample(exampleTemplateIds.offboarding)
    const title = template.versions[0]?.definition.documents[0]?.title ?? ''
    const closed = inRouter(<TemplateEditorView template={template} actions={[]} onSaved={() => {}} />)
    expect(closed).not.toContain('<textarea')
    const html = inRouter(
      <TemplateEditorView template={template} actions={[]} onSaved={() => {}} focusDocument={title} />,
    )
    expect(html).toContain('O que a IA lê neste fluxo')
    expect(html.match(/<textarea/g)).toHaveLength(4)
    expect(html).toContain(`>${title}</label>`)
  })

  it('reports the test of the draft on past requests', () => {
    const html = renderToStaticMarkup(<TestResults tests={testExample()} onClose={() => {}} />)
    expect(html).toContain('Teste nos últimos pedidos')
    expect(html).toContain('Admissão · Aurora Lins')
    expect(renderToStaticMarkup(<TestResults tests={[]} onClose={() => {}} />)).toContain(
      'Ainda não há pedidos deste fluxo para testar.',
    )
  })

  it('keeps the example suggestions valid for the server', () => {
    const [suggestion] = suggestionsExample(exampleTemplateIds.clt)
    expect(flowDefinitionSchema.safeParse(suggestion?.definition).success).toBe(true)
  })
})

describe('settings loading', () => {
  it('draws the template list with every flow kind beside the editor bones', () => {
    const html = renderToStaticMarkup(<FlowTemplatesLoading />)
    expect(html).toContain('role="status"')
    expect(html).toContain('class="sg-side"')
    for (const kind of ['Contratação', 'Admissão', 'Desligamento']) expect(html).toContain(kind)
    expect(html).toContain('sg-bones-step')
    expect(html).not.toContain('sk-table')
  })

  it('draws the editor in the shape of the rules and the steps', () => {
    const html = renderToStaticMarkup(<TemplateEditorLoading />)
    expect(html).toContain('Carregando o modelo')
    expect(html.match(/sg-bones-field/g)).toHaveLength(4)
    expect(html.match(/sg-bones-step"/g)).toHaveLength(6)
  })
})

describe('settings client', () => {
  it('calls the flow template routes', async () => {
    const calls: { url: string; method: string; body: string }[] = []
    const template = templateExample(exampleTemplateIds.offboarding)
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? 'GET', body: String(init.body) })
      const body = url.endsWith('/test') ? { tests: testExample() } : template
      return new Response(JSON.stringify(body), { status: 200 })
    }) as unknown as typeof fetch
    const definition = template.versions[0]?.definition
    if (!definition) throw new Error('missing definition')
    await createTemplate({ kind: 'offboarding', name: 'Pedido da pessoa', from: null }, fetcher)
    await saveDraft(template.id, definition, fetcher)
    await publishTemplate(template.id, fetcher)
    await testTemplate(template.id, 4, fetcher)
    expect(calls.map((call) => `${call.method} ${call.url}`)).toEqual([
      'POST /api/flows/templates',
      `PUT /api/flows/templates/${template.id}/draft`,
      `POST /api/flows/templates/${template.id}/publish`,
      `POST /api/flows/templates/${template.id}/test`,
    ])
    expect(JSON.parse(calls[1]?.body ?? '{}').definition.steps).toHaveLength(3)
    expect(JSON.parse(calls[3]?.body ?? '{}')).toEqual({ limit: 4 })
  })

  it('keeps the error code the server answers', async () => {
    const fetcher = (async () =>
      new Response(JSON.stringify({ error: 'unknown_action' }), { status: 422 })) as unknown as typeof fetch
    const failure = await publishTemplate('x', fetcher).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(SendError)
    expect((failure as SendError).code).toBe('unknown_action')
  })
})

describe('agent launches', () => {
  it('lists every agent off, with the direct messages switch nested under the climate reading only when it is on', () => {
    const off = exampleLaunches().map((launch) => ({ ...launch, enabled: false, changedAt: null }))
    const html = inRouter(<AgentsBody launches={off} onSaved={() => {}} />)
    expect(html).toContain('Lembrete de 1:1 pela agenda')
    expect(html).toContain('Feedback entre pessoas')
    expect(html).toContain('Check-in semanal')
    expect(html).toContain('Leitura do clima por outros sinais')
    expect(html).toContain('nas partes que o time de Gente deixa ligadas aqui.')
    expect(html).toContain('Quem deu o feedback confirma antes')
    expect(html.match(/>Desligado</g)).toHaveLength(5)
    expect(html).not.toContain('Mensagens diretas no clima')
    const on = exampleLaunches().map((launch) => ({
      ...launch,
      enabled: launch.key === 'climate_signals' || launch.key === 'slack_direct_climate',
      changedAt: null,
    }))
    const nested = inRouter(<AgentsBody launches={on} onSaved={() => {}} />)
    expect(nested).toContain('class="sg-agent-sub"')
    expect(nested).toContain('class="sg-agent is-nested"')
    expect(nested.indexOf('Leitura do clima por outros sinais')).toBeLessThan(
      nested.indexOf('Mensagens diretas no clima'),
    )
    expect(nested).toContain('Ficam de fora as conversas com Gente')
    expect(nested).toContain('A IA lê só quem participou e quando')
    expect(nested).not.toContain('Regras de Lembrete de 1:1')
    expect(nested).not.toContain('Regras de Feedback entre pessoas')
    expect(messages.agents.items.weekly_checkin.rules).toBe(
      'A IA lê só médias de grupos com 5 respostas ou mais e compara cada time com as 3 semanas anteriores.',
    )
    expect(messages.agents.items.slack_direct_climate.rules).toBe('A IA lê só grupos de 5 pessoas ou mais.')
    expect(exampleLaunches().find((launch) => launch.key === 'slack_direct_climate')?.enabled).toBe(true)
  })
})

describe('slack channels taken out of the climate', () => {
  const same = async () => exampleSlackChannels()
  const view = (data: SlackChannels) =>
    renderToStaticMarkup(<SlackChannelsView data={data} onAdd={same} onRemove={same} onChange={() => {}} />)

  it('lists the channels Gente took out, with a way to read each one again', () => {
    const data = exampleSlackChannels()
    expect(slackChannelsSchema.safeParse(data).success).toBe(true)
    const html = view(data)
    expect(html).toContain('Canais que não entram no clima')
    expect(html).toContain('sem a Colmeia entrar em nenhum')
    expect(html).toContain('financeiro')
    expect(html).toContain('9 pessoas')
    expect(html).toContain('aria-label="Voltar a ler #financeiro"')
    expect(html).toContain('Tirar um canal')
    expect(html).not.toContain('produto')
    expect(html).not.toContain('role="alertdialog"')
    expect(LEAVE_MS).toBe(300)
  })

  it('starts empty, saying every public channel of who connected comes in', () => {
    const html = view({ available: true, channels: [], options: exampleSlackChannels().options })
    expect(html).toContain('Nenhum canal fora. Todos os canais públicos de quem conectou entram na leitura.')
    expect(html.indexOf('Nenhum canal fora.')).toBeLessThan(html.indexOf('Tirar um canal'))
  })

  it('says in the row what the reading reads and never reads, with a link to Meu Slack', () => {
    const climate = messages.agents.items.climate_signals
    expect(climate.rules).toBe('A IA lê só times com 5 pessoas ou mais.')
    expect(climate.reads).toContain('os canais públicos de quem conectou o Slack')
    expect(climate.never).toContain('Nunca guarda nome, citação, mensagem ou canal')
    const html = inRouter(
      <LaunchRow
        launch={{ key: 'climate_signals', enabled: false, changedBy: null, changedAt: null }}
        onSaved={() => {}}
      />,
    )
    expect(html).toContain(climate.reads)
    expect(html).toContain('href="/me/slack" data-discover="true">Ver o que a Colmeia lê</a>')
    expect(html).toContain('Regras de Leitura do clima')
  })

  it('takes out and puts back channels through the reading, with no join', async () => {
    const calls: { url: string; method: string; body?: string }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body as string | undefined })
      return Response.json({ available: true, channels: [], options: [] })
    }) as unknown as typeof fetch
    await addSlackChannel('C0EXAMPLE03', fetcher)
    await removeSlackChannel('C0EXAMPLE03', fetcher)
    expect(calls).toEqual([
      {
        url: '/api/pulse/signals/slack-channels',
        method: 'POST',
        body: JSON.stringify({ channelId: 'C0EXAMPLE03' }),
      },
      { url: '/api/pulse/signals/slack-channels/C0EXAMPLE03', method: 'DELETE', body: undefined },
    ])
  })
})
