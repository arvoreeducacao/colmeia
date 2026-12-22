import { CaretRight, WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useEffect, useId, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { interpolate, plural } from '../../i18n/format.js'
import { pageTitle } from '../../shell/page-header.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { byText, DataTable, dataColumns, TableEmpty } from '../../ui/data-table.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { RadioGroup } from '../../ui/radio-group.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { useReloadable } from '../time/use-reloadable.js'
import {
  type CatalogOptions,
  loadCatalogOptions,
  loadMergePreview,
  MergeChanged,
  type MergeInput,
  type MergePreview,
  mergePositions,
  sameAccess,
} from './api.js'
import {
  type Change,
  changesFor,
  firstDraft,
  joinNames,
  type MergeDraft,
  memberLabel,
  newcomersText,
  outcomeText,
  packageName,
} from './merge-words.js'
import { positionsMessages } from './messages.js'
import { nameProblem } from './name-form.js'
import { newNameOf, pickProblem, SeniorityField, settlePick } from './pick-fields.js'

const t = positionsMessages.merge
const column = dataColumns<Change>()

const changeColumns = column.columns([
  column.accessor((row) => row.name, {
    id: 'person',
    header: t.columns.person,
    sortFn: byText,
    meta: { label: t.columns.person },
    cell: ({ row }) => <b>{row.original.name}</b>,
  }),
  column.accessor((row) => row.from, {
    id: 'from',
    header: t.columns.from,
    sortFn: byText,
    meta: { label: t.columns.from },
  }),
  column.accessor((row) => row.to, {
    id: 'to',
    header: t.columns.to,
    sortFn: byText,
    meta: { label: t.columns.to },
  }),
])

type Problems = { title?: string; package?: string; tracks?: string; general?: string }

export function problemsOf(preview: MergePreview, draft: MergeDraft): Problems {
  return {
    ...(draft.title.trim().length < 2 ? { title: positionsMessages.dialog.short } : {}),
    ...(preview.packages.length > 0 && !draft.packageFrom ? { package: t.choose } : {}),
    ...(preview.tracks.some((track) => draft.tracks[track.id] === undefined) ? { tracks: t.choose } : {}),
  }
}

export async function inputOf(
  preview: MergePreview,
  draft: MergeDraft,
  settle: typeof settlePick = settlePick,
): Promise<MergeInput> {
  const created = new Map<string, Promise<string | null>>()
  const settled = (value: string | null) => {
    if (newNameOf(value) === null) return Promise.resolve(value)
    const known = created.get(value as string) ?? settle('seniority', value)
    created.set(value as string, known)
    return known
  }
  return {
    key: preview.key,
    positionId: draft.positionId,
    title: draft.title.trim(),
    members: await Promise.all(
      preview.members.map(async (member) => ({
        positionId: member.id,
        seniorityId: await settled(draft.seniorities[member.id] ?? null),
      })),
    ),
    packageFrom: preview.packages.length > 0 ? draft.packageFrom : null,
    tracks: preview.tracks.map((track) => ({ id: track.id, keep: draft.tracks[track.id] === true })),
  }
}

export function MergeForm({
  preview,
  seniorities,
  title,
  keep,
  save,
  onDone,
  onChanged,
}: {
  preview: MergePreview
  seniorities: CatalogOptions['seniorities']
  title: string | null
  keep: string | null
  save: (input: MergeInput) => Promise<unknown>
  onDone: () => void
  onChanged: () => void
}) {
  const [draft, setDraft] = useState(() => firstDraft(preview, { title, keep }))
  const [named, setNamed] = useState(title !== null)
  const [problems, setProblems] = useState<Problems>({})
  const [busy, setBusy] = useState(false)
  const { members } = preview
  const several = members.length > 1
  const ids = useFieldIds({ label: t.name, error: problems.title })
  const changes = useMemo(
    () =>
      changesFor(
        members,
        draft,
        (value) => newNameOf(value) ?? seniorities.find((item) => item.id === value)?.name ?? null,
      ),
    [members, draft, seniorities],
  )
  const change = (patch: Partial<MergeDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setProblems({})
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const missing = problemsOf(preview, draft)
    setProblems(missing)
    if (Object.keys(missing).length > 0) return
    setBusy(true)
    try {
      await save(await inputOf(preview, draft))
      onDone()
    } catch (error) {
      if (error instanceof MergeChanged) {
        onChanged()
        return
      }
      const duplicate = nameProblem(error)
      setProblems(duplicate ? { title: duplicate } : { general: pickProblem(error, t.failed) })
      setBusy(false)
    }
  }
  const waiting = problemsOf(preview, draft)
  const missingId = useId()
  const moving = members
    .filter((member) => member.id !== draft.positionId)
    .reduce((sum, member) => sum + member.people.length, 0)
  return (
    <form className="pos-merge" noValidate onSubmit={(event) => void submit(event)}>
      <ModelHead
        title={plural(members.length, t.heading)}
        summary={interpolate(plural(moving, t.summary), { title: draft.title.trim() })}
      />
      {several ? (
        <section className="pos-block">
          <h3>{t.keep}</h3>
          <RadioGroup
            className="pos-choices"
            label={t.keep}
            hideLabel
            value={draft.positionId}
            onChange={(positionId) =>
              change({
                positionId,
                ...(named ? {} : { title: members.find((member) => member.id === positionId)?.title ?? '' }),
              })
            }
            options={members.map((member) => ({
              value: member.id,
              disabled: member.archived,
              label: (
                <span className="pos-choice">
                  <b>{memberLabel(member)}</b>
                  <small>{member.archived ? t.archived : plural(member.people.length, t.people)}</small>
                </span>
              ),
            }))}
          />
        </section>
      ) : null}
      <section className="pos-block">
        <div className="pos-field pos-name-field">
          <FieldLabel ids={ids} label={t.name} />
          <Input
            id={ids.controlId}
            value={draft.title}
            maxLength={120}
            autoComplete="off"
            aria-invalid={problems.title ? true : undefined}
            aria-describedby={ids.describedBy}
            onChange={(event) => {
              setNamed(true)
              change({ title: event.target.value })
            }}
          />
          <FieldNotes ids={ids} error={problems.title} />
        </div>
      </section>
      <section className="pos-block">
        <h3>{t.seniority}</h3>
        <p className="e-muted pos-note">{t.seniorityHint}</p>
        <ul className="pos-rows">
          {members.map((member) => (
            <li key={member.id}>
              <span className="pos-choice">
                <b>{memberLabel(member)}</b>
                <small>{plural(member.people.length, t.people)}</small>
              </span>
              <SeniorityField
                label={interpolate(t.seniorityOf, { name: memberLabel(member) })}
                hideLabel
                hint=""
                placeholder={positionsMessages.pick.noSeniority}
                seniorities={seniorities}
                value={draft.seniorities[member.id] ?? null}
                onChange={(value) => change({ seniorities: { ...draft.seniorities, [member.id]: value } })}
              />
            </li>
          ))}
        </ul>
      </section>
      {preview.packages.length > 0 ? (
        <section className="pos-block">
          <h3>{t.packages}</h3>
          <p className="e-muted pos-note">{t.accessNote}</p>
          <RadioGroup
            className="pos-choices"
            label={t.packages}
            hideLabel
            required
            value={draft.packageFrom}
            error={problems.package}
            onChange={(packageFrom) => change({ packageFrom })}
            options={preview.packages.map((option) => ({
              value: option.from as string,
              label: (
                <span className="pos-choice">
                  <b>{packageName(option.from, members)}</b>
                  {option.from === sameAccess ? (
                    <>
                      <small>{t.packageSameHint}</small>
                      <small>
                        {newcomersText(members.find((member) => member.id === draft.positionId)?.systems)}
                      </small>
                    </>
                  ) : (
                    <>
                      <small>
                        {option.systems.length > 0 ? `${joinNames(option.systems)}.` : t.noSystems}
                      </small>
                      <small>{outcomeText(option.outcome)}</small>
                    </>
                  )}
                </span>
              ),
            }))}
          />
        </section>
      ) : null}
      {preview.tracks.length > 0 ? (
        <section className="pos-block">
          <h3>{plural(preview.tracks.length, t.tracks)}</h3>
          <ul className="pos-rows">
            {preview.tracks.map((track) => (
              <li key={track.id}>
                <span className="pos-choice">
                  <b>{track.title}</b>
                  <small>
                    {interpolate(t.trackToday, {
                      names: joinNames(
                        members.filter((member) => track.positionIds.includes(member.id)).map(memberLabel),
                      ),
                    })}
                  </small>
                </span>
                <Select
                  label={interpolate(t.trackChoice, { name: track.title })}
                  hideLabel
                  placeholder={t.trackPlaceholder}
                  value={
                    draft.tracks[track.id] === undefined ? null : draft.tracks[track.id] ? 'keep' : 'drop'
                  }
                  error={draft.tracks[track.id] === undefined ? problems.tracks : undefined}
                  options={[
                    { value: 'keep', label: plural(track.starts, t.trackKeep) },
                    { value: 'drop', label: plural(track.stops, t.trackDrop) },
                  ]}
                  onChange={(value) => change({ tracks: { ...draft.tracks, [track.id]: value === 'keep' } })}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="pos-block">
        <h3>{t.movers}</h3>
        <DataTable
          className="e-stack"
          columns={changeColumns}
          rows={changes}
          rowId={(row) => row.id}
          pageSize={20}
          empty={<TableEmpty title={t.noMovers} />}
        />
        {preview.requests > 0 ? <p className="pos-note">{plural(preview.requests, t.requests)}</p> : null}
      </section>
      <footer className="pos-merge-foot">
        <p className="e-muted pos-note">{t.note}</p>
        {waiting.package || waiting.tracks ? (
          <p className="pos-note" id={missingId}>
            {waiting.package ? t.missing.package : t.missing.tracks}
          </p>
        ) : null}
        {problems.general ? (
          <p className="e-field-error" role="alert">
            <WarningCircle weight="fill" aria-hidden="true" />
            {problems.general}
          </p>
        ) : null}
        <div className="pos-form-actions">
          <ButtonLink variant="quiet" to="/settings/positions">
            {t.cancel}
          </ButtonLink>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || Boolean(waiting.package || waiting.tracks)}
            aria-describedby={waiting.package || waiting.tracks ? missingId : undefined}
          >
            {busy ? t.busy : plural(members.length, t.confirm)}
          </Button>
        </div>
      </footer>
    </form>
  )
}

export function MergePage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const wanted = params.getAll('id').join(',')
  const [stale, setStale] = useState(false)
  const load = useCallback(
    (signal: AbortSignal) =>
      Promise.all([loadMergePreview(wanted.split(','), signal), loadCatalogOptions(signal)]),
    [wanted],
  )
  const { resource, reload } = useReloadable(() => load)
  useEffect(() => {
    document.title = pageTitle(t.title)
  }, [])
  return (
    <>
      <header className="e-top">
        <nav aria-label={t.crumb} className="rc-crumb">
          <Link className="rc-crumb-link" to="/settings/positions">
            {positionsMessages.title}
          </Link>
          <CaretRight aria-hidden="true" />
          <span aria-current="page">{t.title}</span>
        </nav>
      </header>
      <div className="e-body">
        {stale ? (
          <p className="e-field-error" role="alert">
            <WarningCircle weight="fill" aria-hidden="true" />
            {t.changed}
          </p>
        ) : null}
        <ResourceView resource={resource} loading={t.loading} shape="form" error={positionsMessages.failure}>
          {([preview, options]) => (
            <MergeForm
              key={preview.key}
              preview={preview}
              seniorities={options.seniorities}
              title={params.get('title')}
              keep={params.get('keep')}
              save={mergePositions}
              onDone={() => void navigate('/settings/positions?tab=merged')}
              onChanged={() => {
                setStale(true)
                reload()
              }}
            />
          )}
        </ResourceView>
      </div>
    </>
  )
}
