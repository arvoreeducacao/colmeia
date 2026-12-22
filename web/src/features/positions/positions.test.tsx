import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import {
  archiveEntry,
  correctPlacement,
  createEntry,
  DuplicateName,
  editsPositions,
  NeedsReview,
  orderSeniorities,
  renameEntry,
} from './api.js'
import { CorrectForm, EffectsList } from './correct-dialog.js'
import { exampleCatalog, exampleOptions } from './example.js'
import { nameProblem } from './name-form.js'
import { createdOption, pickOptions, pickProblem, settlePick } from './pick-fields.js'
import { CatalogView, moved, rowsOf, searchRows, usesOf } from './positions-page.js'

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
    expect(html).toContain('Abre tarefa para dar acesso')
    expect(html).toContain('CRM (Vendas)')
    expect(html).not.toContain('Abre tarefa para tirar acesso')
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
