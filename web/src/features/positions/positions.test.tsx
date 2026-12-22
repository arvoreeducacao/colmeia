import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import {
  archiveEntry,
  correctPlacement,
  createEntry,
  DuplicateName,
  editsPositions,
  MergeChanged,
  mergePositions,
  NeedsReview,
  orderSeniorities,
  renameEntry,
} from './api.js'
import { CleanupView } from './cleanup-page.js'
import { applyCleanup, chooseLink, cleanupSummary, mixedNames, searchGroups } from './cleanup-words.js'
import { CorrectForm, EffectsList } from './correct-dialog.js'
import {
  exampleCatalog,
  exampleCleanup,
  exampleMergePreview,
  exampleMerges,
  exampleOptions,
  exampleUndoPreview,
} from './example.js'
import { inputOf, MergeForm, problemsOf } from './merge-page.js'
import { changesFor, firstDraft, newcomersText, outcomeText } from './merge-words.js'
import { MergedList, UndoView } from './merged-list.js'
import { nameProblem } from './name-form.js'
import { createdOption, pickOptions, pickProblem, settlePick } from './pick-fields.js'
import { CatalogView, mergeLink, moved, rowsOf, searchRows, usesOf } from './positions-page.js'

const nothing = () => undefined
const actions = { rename: nothing, archive: async () => true, order: nothing }

const render = (search = '') =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/settings/positions${search}`]}>
      <CatalogView catalog={exampleCatalog()} onCreate={nothing} actions={actions} />
    </MemoryRouter>,
  )

const answering = (status: number, body: unknown) =>
  vi.fn(async () => Response.json(body, { status })) as unknown as typeof fetch

describe('the positions page', () => {
  it('lists the positions with who uses each one, and tells repeated names apart', () => {
    const html = render()
    expect(html).toContain('8 cargos com 27 pessoas')
    expect(html).toContain('Novo cargo')
    expect(html).toContain('nível Analista Pleno')
    expect(html).toContain('Pacote de acesso com 5 sistemas, 1 trilha')
    expect(html).toContain('aria-label="Arquivar Analista CS"')
    expect(html).not.toContain('Assistente de Eventos')
  })

  it('keeps the seniorities in their order, and the archived ones apart', () => {
    const seniorities = render('?tab=seniorities')
    expect(seniorities.indexOf('>Júnior<')).toBeLessThan(seniorities.indexOf('>Sênior<'))
    expect(seniorities).toMatch(
      /disabled="" [^>]*aria-label="Subir Júnior"|aria-label="Subir Júnior"[^>]*disabled=""/,
    )
    expect(seniorities).not.toContain('Trainee')
    const archived = render('?tab=archived')
    expect(archived).toContain('Trazer Trainee de volta')
    expect(archived).toContain('Assistente de Eventos')
    expect(archived).not.toContain('Novo cargo')
  })

  it('finds a position without accents and by its old level', () => {
    const rows = rowsOf(exampleCatalog(), 'positions')
    expect(searchRows(rows, 'conteudo').map((row) => row.name)).toEqual(['Analista de Conteúdo'])
    expect(searchRows(rows, 'designer junior').map((row) => row.level)).toEqual(['Analista Júnior'])
    expect(render('?q=nada')).toContain('Nada com “nada”')
  })

  it('moves a seniority one place and stops at the ends', () => {
    expect(moved(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b'])
    expect(moved(['a', 'b'], 'a', -1)).toEqual(['a', 'b'])
    expect(usesOf({ systems: 1, tracks: 0 })).toBe('Pacote de acesso com 1 sistema')
  })

  it('opens only for the people team', () => {
    expect(editsPositions({ roles: ['employee'] })).toBe(false)
    expect(editsPositions({ roles: ['employee', 'payroll'] })).toBe(false)
    expect(editsPositions({ roles: ['people_team'] })).toBe(true)
  })
})

describe('picking a position in a form', () => {
  const entries = [
    { id: 'b', label: 'Designer' },
    { id: 'a', label: 'Analista' },
    { id: 'z', label: 'Antigo', archived: true },
  ]

  it('hides the archived ones unless the person already has one', () => {
    expect(pickOptions('position', entries, null).map((option) => option.value)).toEqual(['a', 'b'])
    expect(pickOptions('position', entries, 'z').map((option) => option.value)).toContain('z')
    expect(pickOptions('position', entries, 'new:Editora').at(-1)).toEqual({
      value: 'new:Editora',
      label: 'Editora',
    })
  })

  it('offers to create only a name that is not there', () => {
    const options = pickOptions('position', entries, null)
    expect(createdOption('position', options, 'DESIGNER')).toBeNull()
    expect(createdOption('position', options, 'E')).toBeNull()
    expect(createdOption('position', options, 'Editora')).toEqual({
      value: 'new:Editora',
      label: 'Criar o cargo “Editora”',
    })
  })

  it('creates the new name once, and uses the one that is already there', async () => {
    const create = vi.fn(async () => 'created')
    expect(await settlePick('position', 'a', create)).toBe('a')
    expect(await settlePick('seniority', null, create)).toBeNull()
    expect(create).not.toHaveBeenCalled()
    expect(await settlePick('seniority', 'new:Trainee', create)).toBe('created')
    const repeated = (archived: boolean) => async () => {
      throw new DuplicateName({ id: 'there', name: 'Trainee', archived })
    }
    expect(await settlePick('seniority', 'new:trainee', repeated(false))).toBe('there')
    const refused = await settlePick('seniority', 'new:trainee', repeated(true)).catch((error) => error)
    expect(pickProblem(refused, 'other')).toContain('“Trainee” está arquivado')
    expect(pickProblem(new Error('x'), 'other')).toBe('other')
  })
})

describe('the requests of the positions page', () => {
  it('writes each kind on its own path', async () => {
    const fetcher = answering(200, { id: '00000000-0000-4000-8000-0000000000a1', ok: true })
    await createEntry('position', 'Editora', fetcher)
    await createEntry('seniority', 'Trainee', fetcher)
    await renameEntry('seniority', 's1', 'Trainee', fetcher)
    await archiveEntry('position', 'p1', true, fetcher)
    await orderSeniorities(['s2', 's1'], fetcher)
    const calls = vi.mocked(fetcher).mock.calls as unknown as [string, RequestInit][]
    expect(calls.map(([path, init]) => [init.method, path, init.body])).toEqual([
      ['POST', '/api/positions', '{"title":"Editora"}'],
      ['POST', '/api/positions/seniorities', '{"name":"Trainee"}'],
      ['PUT', '/api/positions/seniorities/s1', '{"name":"Trainee"}'],
      ['PUT', '/api/positions/p1/archived', '{"archived":true}'],
      ['PUT', '/api/positions/seniorities/order', '{"ids":["s2","s1"]}'],
    ])
  })

  it('says which name is repeated and where it is', async () => {
    const existing = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Editora', archived: true }
    const refused = await createEntry(
      'position',
      'editora',
      answering(409, { error: 'duplicate_name', existing }),
    ).catch((error) => error)
    expect(nameProblem(refused)).toContain('“Editora” está em Arquivados')
    expect(nameProblem(new Error('x'))).toBeNull()
  })

  it('brings what changes in access before a correction', async () => {
    const effects = {
      access: { added: [{ systemId: 'crm', name: 'CRM', scope: 'Vendas' }], removed: [] },
      tracks: { added: [], removed: [{ id: 't', title: 'Boas-vindas' }] },
    }
    const refused = await correctPlacement(
      'p1',
      { positionId: null, seniorityId: null },
      answering(409, { error: 'needs_review', key: 'k', effects }),
    ).catch((error) => error)
    expect(refused).toBeInstanceOf(NeedsReview)
    const html = renderToStaticMarkup(<EffectsList effects={effects} />)
    expect(html).toContain('Abre pedido para dar acesso')
    expect(html).toContain('CRM (Vendas)')
    expect(html).not.toContain('Abre pedido para tirar acesso')
    expect(html).toContain('Boas-vindas')
  })

  it('shows the position and the seniority of the person side by side', () => {
    const options = exampleOptions()
    const html = renderToStaticMarkup(
      <CorrectForm
        options={options}
        placement={{
          positionId: options.positions[0]?.id ?? null,
          seniorityId: options.seniorities[1]?.id ?? null,
        }}
        save={async () => undefined}
        onClose={nothing}
      />,
    )
    expect(html).toContain('Analista de Conteúdo')
    expect(html).toContain('Pleno')
    expect(html).toContain('sem abrir promoção nem avisar a pessoa')
  })
})

describe('merging positions', () => {
  const preview = exampleMergePreview()
  const [leaving, kept] = preview.members.map((member) => member.id) as [string, string]
  const nameOf = (value: string | null) =>
    exampleOptions().seniorities.find((item) => item.id === value)?.name ?? null

  it('starts from the position with more people and suggests each seniority', () => {
    const draft = firstDraft(preview)
    expect(draft).toMatchObject({
      positionId: kept,
      title: 'Analista de Sucesso do Cliente',
      packageFrom: null,
    })
    expect(nameOf(draft.seniorities[leaving] ?? null)).toBe('Júnior')
    expect(firstDraft(preview, { keep: leaving, title: 'Sucesso' })).toMatchObject({
      positionId: leaving,
      title: 'Sucesso',
    })
  })

  it('shows what changes for each person and keeps the seniority they have', () => {
    const changes = changesFor(preview.members, firstDraft(preview), nameOf)
    expect(changes.map((change) => [change.name, change.from, change.to])).toEqual([
      ['Caio Nogueira', 'Analista CS, Júnior', 'Analista de Sucesso do Cliente, Júnior'],
      ['Lívia Sampaio', 'Analista CS, Pleno', 'Analista de Sucesso do Cliente, Pleno'],
      ['Rui Tavares', 'Analista CS, Júnior', 'Analista de Sucesso do Cliente, Júnior'],
    ])
  })

  it('asks for the choices that change access and tracks, with nothing picked before', async () => {
    const draft = firstDraft(preview)
    expect(Object.keys(problemsOf(preview, draft))).toEqual(['package', 'tracks'])
    const ready = {
      ...draft,
      packageFrom: kept,
      tracks: { customer: false },
      seniorities: { [leaving]: 'new:Trainee', [kept]: 'new:Trainee' },
    }
    expect(problemsOf(preview, ready)).toEqual({})
    const settle = vi.fn(async () => 'created')
    const input = await inputOf(preview, ready, settle)
    expect(settle).toHaveBeenCalledTimes(1)
    expect(input.members.map((member) => member.seniorityId)).toEqual(['created', 'created'])
    expect(input.tracks).toEqual([{ id: 'customer', keep: false }])
  })

  it('says who gains and who loses access', () => {
    expect(outcomeText({ gains: [{ people: 3, names: ['CRM', 'Metabase'] }], losses: [] })).toBe(
      '3 pessoas passam a receber CRM e Metabase. Ninguém perde acesso.',
    )
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <MergeForm
          preview={preview}
          seniorities={exampleOptions().seniorities}
          title={null}
          keep={null}
          save={async () => ''}
          onDone={nothing}
          onChanged={nothing}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('Juntar 2 cargos')
    expect(html).toContain('8 pessoas deixam de receber Metabase.')
    expect(html).toContain('1 trilha não é de todos os cargos')
    expect(html).toContain('1 admissão ou mudança de cargo em andamento')
    expect(html.indexOf('Ninguém muda de acesso agora')).toBeLessThan(html.indexOf('O de Analista CS'))
    expect(html).toContain('Quem entrar neste cargo depois recebe CRM e Metabase.')
    expect(html).toContain('Falta escolher o pacote de acesso.')
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""/)
    expect(newcomersText([])).toBe('Quem entrar neste cargo depois não recebe nenhum sistema.')
  })

  it('sends the merge and tells when something changed', async () => {
    const input = await inputOf(preview, firstDraft(preview))
    await expect(mergePositions(input, answering(201, { id: leaving }))).resolves.toBe(leaving)
    await expect(mergePositions(input, answering(409, { error: 'changed' }))).rejects.toThrow(MergeChanged)
    const merged = new DuplicateName({
      id: leaving,
      name: 'Analista CS',
      archived: true,
      mergedInto: 'Analista',
    })
    expect(nameProblem(merged)).toBe('“Analista CS” foi juntado em “Analista”. Use esse cargo.')
    expect(pickProblem(merged, 'other')).toContain('foi juntado em')
    expect(mergeLink(['a', 'b'])).toBe('/settings/positions/merge?id=a&id=b')
  })

  it('lists the merges and says what an undo brings back', () => {
    const list = renderToStaticMarkup(<MergedList merges={exampleMerges()} onUndone={nothing} />)
    expect(list).toContain('Desfazer a junção de Analista de Sucesso do Cliente')
    expect(list).toContain('Desfeito por Teresa Brandão, 21 de dezembro de 2026')
    const undo = renderToStaticMarkup(
      <UndoView
        preview={{ ...exampleUndoPreview(), keepsPackage: true }}
        busy={false}
        problem={null}
        onConfirm={nothing}
        onClose={nothing}
      />,
    )
    expect(undo).toContain('2 pessoas voltam para o cargo de antes: Caio Nogueira e Rui Tavares.')
    expect(undo).toContain('Metabase: 2 pessoas')
    expect(undo).toContain('fica como está')
    expect(undo.indexOf('O que volta')).toBeLessThan(undo.indexOf('O que não volta'))
    expect(undo).toContain('Trilha já concluída continua concluída.')
  })
})

describe('separating the seniority from the names', () => {
  const groups = exampleCleanup()
  const [support, sales, design] = groups as [
    (typeof groups)[number],
    (typeof groups)[number],
    (typeof groups)[number],
  ]
  const memberId = support.members[0]?.id as string

  it('invites from the list of positions only when there is something to separate', () => {
    const page = (cleanup: typeof groups) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <CatalogView catalog={exampleCatalog()} cleanup={cleanup} onCreate={nothing} actions={actions} />
        </MemoryRouter>,
      )
    expect(page(groups)).toContain('5 cargos com a senioridade para separar')
    expect(page(groups)).toContain('Analista de Suporte Pleno; Analista de Vendas Pleno e mais 3')
    expect(page([])).not.toContain('para separar')
    expect(mixedNames([support])).toEqual({ count: 1, names: 'Analista de Suporte Pleno', more: 0 })
  })

  it('counts only who receives a seniority, and follows what the person changes', () => {
    expect(cleanupSummary(groups, {})).toBe(
      '5 cargos viram 3. 14 pessoas recebem a senioridade no campo próprio.',
    )
    expect(cleanupSummary([support], { [memberId]: null })).toBe('Ninguém recebe senioridade nova.')
    expect(searchGroups(groups, 'junior').map((group) => group.title)).toEqual(['Designer'])
  })

  it('picks what is safe, and leaves to the person what changes access', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <CleanupView
          groups={groups}
          seniorities={exampleOptions().seniorities}
          save={async () => ''}
          onApplied={nothing}
        />
      </MemoryRouter>,
    )
    expect(html).toContain('Aplicar os 2 escolhidos')
    expect(html).toContain('Pacotes de acesso diferentes')
    expect(html).toContain('aria-label="Aplicar em Designer"')
    expect(html).not.toContain('aria-label="Aplicar em Analista de Vendas"')
    expect(chooseLink(sales)).toBe(
      `/settings/positions/merge?${sales.members.map((member) => `id=${member.id}`).join('&')}&title=Analista+de+Vendas&keep=${sales.positionId}`,
    )
  })

  it('applies one after the other, creates a new seniority once and says what did not change', async () => {
    const steps: number[] = []
    const settle = vi.fn(async () => 'created')
    const save = vi.fn(async (input: { title: string }) => {
      if (input.title === 'Designer') throw new MergeChanged()
    })
    const drafts = { [memberId]: 'new:Trainee', [design.members[0]?.id as string]: 'new:Trainee' }
    const problems = await applyCleanup([support, design], drafts, save, (step) => steps.push(step), settle)
    expect(steps).toEqual([1, 2])
    expect(settle).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]?.[0]).toEqual({
      key: 'support',
      positionId: support.positionId,
      title: 'Analista de Suporte',
      members: [{ positionId: memberId, seniorityId: 'created' }],
      packageFrom: null,
      tracks: [],
    })
    expect(problems).toEqual({ [design.positionId]: expect.stringContaining('Algo mudou') })
    const empty = await applyCleanup([support], { [memberId]: null }, save, nothing)
    expect(empty[support.positionId]).toBe('Escolha a senioridade de pelo menos um cargo.')
    expect(save).toHaveBeenCalledTimes(2)
  })
})
