import { ArrowSquareOut, Folder, MagnifyingGlass } from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { driveFolderId } from '../../../../src/offboarding/model.js'
import { ApiError } from '../../api/fetch-json.js'
import { formatCalendarDate, interpolate, normalize, plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { EmptyState } from '../../ui/empty-state.js'
import { FilterTabs } from '../../ui/filter-tabs.js'
import { Input } from '../../ui/input.js'
import { ListEmpty } from '../../ui/list-empty.js'
import { ResourceView } from '../../ui/resource-view.js'
import { clock, localDate } from '../admission/view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { chooseFiles, type FileRow, type FilesOfLeaver, loadFiles } from './api.js'
import { messages } from './messages.js'
import { Crumb } from './offboarding-page.js'
import { firstName } from './view.js'

const text = messages.files

export const kindOf = (type: string): string =>
  text.kinds[(type in text.kinds ? type : 'other') as keyof typeof text.kinds]

export function whoUses(row: Pick<FileRow, 'people' | 'others'>): string {
  const [first = '', second] = row.people
  if (!second) return first
  if (row.others === 0) return interpolate(text.people.two, { first, second })
  return interpolate(plural(row.others, text.people.more), { names: `${first}, ${second}` })
}

export function whenUsed(at: string, now: Date): string {
  const day = localDate(at)
  if (day === localDate(now)) return text.when.today
  if (day === localDate(new Date(now.getTime() - 24 * 60 * 60 * 1000))) return text.when.yesterday
  return interpolate(text.when.on, { date: formatCalendarDate(day) })
}

export const startsMarked = (data: FilesOfLeaver): Set<string> =>
  new Set(data.rows.filter((row) => (data.chosenAt ? row.kept : row.suggested)).map((row) => row.id))

function FileItem({
  row,
  now,
  marked,
  locked,
  onMark,
}: {
  row: FileRow
  now: Date
  marked: boolean
  locked: boolean
  onMark: (marked: boolean) => void
}) {
  const who = whoUses(row)
  return (
    <li className="of-file">
      <Checkbox checked={marked} disabled={locked} onChange={onMark} className="of-file-check">
        <span className="of-file-text">
          <b>{row.title}</b>
          <small>{[kindOf(row.type), who].filter(Boolean).join(' · ')}</small>
        </span>
        {row.lastUsedAt ? <span className="of-file-when">{whenUsed(row.lastUsedAt, now)}</span> : null}
      </Checkbox>
      <a
        className="of-file-open"
        href={`https://drive.google.com/open?id=${encodeURIComponent(row.id)}`}
        target="_blank"
        rel="noreferrer"
        aria-label={interpolate(text.openFile, { title: row.title })}
      >
        <ArrowSquareOut aria-hidden="true" />
      </a>
    </li>
  )
}

export function LeaverFilesView({
  data,
  now,
  onSave,
}: {
  data: FilesOfLeaver
  now: Date
  onSave: (choice: { keep: string[]; folder: string | null }) => Promise<void>
}) {
  const [marked, setMarked] = useState(() => startsMarked(data))
  const [tab, setTab] = useState<'all' | 'marked'>(data.canChange ? 'all' : 'marked')
  const [query, setQuery] = useState('')
  const [folder, setFolder] = useState(data.folder ?? '')
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState<'keep' | 'none' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const name = firstName(data.name)
  const date = formatCalendarDate(data.deletesFrom)
  const shown = useMemo(() => {
    const wanted = normalize(query)
    return data.rows.filter(
      (row) => (tab === 'all' || marked.has(row.id)) && normalize(row.title).includes(wanted),
    )
  }, [data.rows, marked, query, tab])
  const save = async (keep: string[]) => {
    if (keep.length > 0 && !driveFolderId(folder)) {
      setMissing(true)
      return
    }
    setBusy(keep.length > 0 ? 'keep' : 'none')
    setProblem(null)
    try {
      await onSave({ keep, folder: keep.length > 0 ? folder.trim() : null })
    } catch (error) {
      setProblem(error instanceof ApiError && error.status === 409 ? text.changed : text.failed)
      setBusy(null)
    }
  }
  const title = <h1 className="e-model-title">{interpolate(text.title, { name })}</h1>
  if (data.rows.length === 0)
    return (
      <div className="of-files-empty">
        {title}
        <EmptyState
          icon={Folder}
          title={interpolate(text.empty.title, { name })}
          text={interpolate(text.empty.text, { date })}
          action={
            <Button variant="primary" disabled={busy !== null} onClick={() => void save([])}>
              {busy ? text.saving : text.noneStays}
            </Button>
          }
        />
        {problem ? (
          <p className="adm-error" role="alert">
            {problem}
          </p>
        ) : null}
      </div>
    )
  const suggested = data.rows.filter((row) => row.suggested).length
  const about =
    data.chosenAt && data.chosenByName
      ? interpolate(text.chosenBy, {
          name: data.chosenByName,
          date: formatCalendarDate(localDate(data.chosenAt)),
          time: clock(data.chosenAt),
        })
      : `${plural(data.rows.length, text.used)} ${plural(suggested, text.marked[data.suggestedBy])}`.trim()
  return (
    <div className="of-files">
      <section className="of-files-main">
        {title}
        <p className="of-files-about">{about}</p>
        <div className="of-files-tools">
          <FilterTabs
            label={text.filter}
            value={tab}
            onChange={setTab}
            tabs={[
              { id: 'all', label: text.tabs.all, count: data.rows.length },
              { id: 'marked', label: text.tabs.marked, count: marked.size },
            ]}
          />
          <span className="of-files-search">
            <MagnifyingGlass aria-hidden="true" />
            <Input
              type="search"
              aria-label={text.search}
              placeholder={text.search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </span>
        </div>
        {shown.length === 0 ? (
          <ListEmpty
            title={query ? text.noMatch : text.noneMarked}
            clears="search"
            onClear={query ? () => setQuery('') : undefined}
          />
        ) : (
          <ul className="of-files-list">
            {shown.map((row) => (
              <FileItem
                key={row.id}
                row={row}
                now={now}
                marked={marked.has(row.id)}
                locked={!data.canChange || busy !== null}
                onMark={(on) =>
                  setMarked((current) => {
                    const next = new Set(current)
                    if (on) next.add(row.id)
                    else next.delete(row.id)
                    return next
                  })
                }
              />
            ))}
          </ul>
        )}
      </section>
      <aside className="of-files-side">
        {data.canChange ? (
          <>
            <div role="status">
              <h2>{plural(marked.size, text.stay)}</h2>
              <p>{interpolate(marked.size === 0 ? text.allGo : text.othersGo, { date })}</p>
            </div>
            {marked.size > 0 ? (
              <div className="of-files-folder">
                <label htmlFor="of-folder">{text.folder}</label>
                <Input
                  id="of-folder"
                  type="url"
                  inputMode="url"
                  placeholder={text.folderHint}
                  value={folder}
                  disabled={busy !== null}
                  aria-invalid={missing || undefined}
                  aria-describedby={missing ? 'of-folder-missing' : undefined}
                  onChange={(event) => {
                    setFolder(event.target.value)
                    setMissing(false)
                  }}
                />
                {missing ? (
                  <small id="of-folder-missing" className="adm-error" role="alert">
                    {text.folderMissing}
                  </small>
                ) : null}
              </div>
            ) : null}
            <div className="of-actions">
              {marked.size > 0 ? (
                <Button variant="primary" disabled={busy !== null} onClick={() => void save([...marked])}>
                  {busy === 'keep' ? text.saving : plural(marked.size, text.keep)}
                </Button>
              ) : null}
              <Button
                variant={marked.size > 0 ? 'quiet' : 'primary'}
                disabled={busy !== null}
                onClick={() => void save([])}
              >
                {busy === 'none' ? text.saving : text.none}
              </Button>
            </div>
          </>
        ) : (
          <>
            <h2>{plural(marked.size, text.kept)}</h2>
            {data.folder ? (
              <a className="e-btn e-btn-default e-btn-md" href={data.folder} target="_blank" rel="noreferrer">
                {text.openFolder}
              </a>
            ) : null}
          </>
        )}
        {problem ? (
          <p className="adm-error" role="alert">
            {problem}
          </p>
        ) : null}
      </aside>
    </div>
  )
}

export function LeaverFilesPage() {
  const { requestId = '' } = useParams()
  const navigate = useNavigate()
  const { resource } = useReloadable(() => (signal) => loadFiles(requestId, signal))
  const back = `/offboardings/${requestId}`
  const name = resource.status === 'ready' ? resource.data.name : undefined
  return (
    <>
      <Crumb name={name} inside={{ to: back, label: text.crumb }} />
      <ResourceView resource={resource} loading={text.loading} shape="table" error={text.failure}>
        {(data) => (
          <LeaverFilesView
            key={requestId}
            data={data}
            now={new Date()}
            onSave={async (choice) => {
              await chooseFiles(requestId, choice)
              await navigate(back)
            }}
          />
        )}
      </ResourceView>
    </>
  )
}
