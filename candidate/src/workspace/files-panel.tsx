import {
  Browser,
  CaretDown,
  CaretRight,
  File,
  FileCode,
  FileCss,
  FileCsv,
  FileDashed,
  FileHtml,
  FileImage,
  FileJs,
  FileMd,
  FilePy,
  FileSvg,
  FileTs,
  FileX,
  type Icon,
  MagnifyingGlass,
  SidebarSimple,
  X,
} from '@phosphor-icons/react'
import {
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { WorkspaceFile } from '../api.js'
import { BriefText } from '../brief.js'
import { fileSize } from '../copy.js'
import { say } from '../i18n.js'
import { extensionOf, type FileKind, filterTree, hasRenderedView, kindOf } from './file-kinds.js'
import { Empty } from './panels.js'
import PlainEditor, { type EditorProps } from './plain-editor.js'
import { shortcut } from './theme.js'
import { type Doc, type FileSource, type FileTabs, isMissing, type SaveState } from './use-file-tabs.js'
import { Download, ImageView, JsonView, TableView } from './viewers.js'

let editorModule: Promise<{ default: ComponentType<EditorProps> }> | undefined
export function loadEditor() {
  editorModule ??= import('./code-editor.js').catch(() => ({ default: PlainEditor }))
  return editorModule
}
const CodeEditor = lazy(loadEditor)

export type TreeEntry = { path: string; dir: boolean }

export function treeOf(files: readonly WorkspaceFile[]): TreeEntry[] {
  type Node = { path: string; children: Map<string, Node> | null }
  const root = new Map<string, Node>()
  for (const file of files) {
    let level = root
    const parts = file.path.split('/')
    parts.forEach((part, index) => {
      const path = parts.slice(0, index + 1).join('/')
      const leaf = index === parts.length - 1
      const node = level.get(part) ?? { path, children: leaf ? null : new Map<string, Node>() }
      level.set(part, node)
      if (node.children) level = node.children
    })
  }
  const walk = (level: Map<string, Node>): TreeEntry[] =>
    [...level.entries()]
      .sort(([a, left], [b, right]) => Number(!left.children) - Number(!right.children) || a.localeCompare(b))
      .flatMap(([, node]) => [
        { path: node.path, dir: node.children !== null },
        ...(node.children ? walk(node.children) : []),
      ])
  return walk(root)
}

const kindIcons: Partial<Record<FileKind, Icon>> = {
  markdown: FileMd,
  csv: FileCsv,
  tsv: FileCsv,
  image: FileImage,
  svg: FileSvg,
  html: FileHtml,
  json: FileCode,
}
const extensionIcons: Record<string, Icon> = {
  js: FileJs,
  mjs: FileJs,
  cjs: FileJs,
  jsx: FileJs,
  ts: FileTs,
  tsx: FileTs,
  mts: FileTs,
  py: FilePy,
  css: FileCss,
  scss: FileCss,
}
const iconOf = (path: string): Icon => kindIcons[kindOf(path)] ?? extensionIcons[extensionOf(path)] ?? File
const nameOf = (path: string) => path.split('/').at(-1) ?? path

function useFresh(files: readonly WorkspaceFile[]): Set<string> {
  const known = useRef<Map<string, number> | null>(null)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  useEffect(() => {
    const now = new Map(files.map((file) => [file.path, file.mtime ?? 0]))
    const before = known.current
    if (files.length) known.current = now
    if (!before) return
    const changed = [...now].filter(([path, mtime]) => before.get(path) !== mtime).map(([path]) => path)
    setFresh(new Set(changed))
  }, [files])
  return fresh
}

function Highlight({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return <span>{text}</span>
  return (
    <span>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </span>
  )
}

const saveText = (): Record<SaveState, string> => ({
  saved: say('Salvo', 'Saved'),
  saving: say('Salvando…', 'Saving…'),
  error: say('Não salvou. Tentando de novo', 'Not saved. Trying again'),
  synced: say('Atualizado agora', 'Just updated'),
})
const saveDot: Record<SaveState, string> = {
  saved: 'e-dot ok',
  saving: 'e-dot',
  error: 'e-dot risk',
  synced: 'e-dot agent',
}

function Viewer({
  source,
  path,
  doc,
  asCode,
  tabs,
  readOnly,
}: {
  source: FileSource
  path: string
  doc: Doc | undefined
  asCode: boolean
  tabs: FileTabs
  readOnly: boolean
}) {
  if (!doc) return <div className="w-pane" aria-busy="true" />
  if (isMissing(doc))
    return <Empty icon={FileX} title={say('Este arquivo não existe mais', 'This file no longer exists')} />
  const kind = kindOf(path)
  const raw = source.rawUrl(path, { version: doc.mtime })
  const download = source.rawUrl(path, { download: true })
  if (kind === 'image') return <ImageView key={raw} src={raw} name={nameOf(path)} size={doc.size} />
  if (doc.content === null)
    return (
      <Empty
        icon={FileDashed}
        title={
          doc.tooLarge
            ? say('O arquivo é grande demais para abrir aqui', 'The file is too large to open here')
            : say('Este arquivo não é de texto', 'This is not a text file')
        }
      >
        <p>{fileSize(doc.size)}</p>
        <Download href={download} />
      </Empty>
    )
  if (!asCode && kind === 'markdown')
    return (
      <div className="w-scroll">
        <div className="w-brief">
          <BriefText text={doc.content} />
        </div>
      </div>
    )
  if (!asCode && kind === 'csv') return <TableView text={doc.content} delimiter="," />
  if (!asCode && kind === 'tsv') return <TableView text={doc.content} delimiter={'\t'} />
  if (!asCode && kind === 'json') return <JsonView text={doc.content} />
  if (!asCode && kind === 'svg') return <ImageView key={raw} src={raw} name={nameOf(path)} size={doc.size} />
  return (
    <Suspense fallback={<div className="w-pane" aria-busy="true" />}>
      <CodeEditor
        key={path}
        path={path}
        content={doc.content}
        onChange={tabs.change}
        onPaste={(from, chars) => source.onPaste?.(from, chars)}
        readOnly={readOnly}
      />
    </Suspense>
  )
}

export function FilesPanel({
  source,
  files,
  tabs,
  wide,
  readOnly = false,
  toolbar,
  searchFocus = false,
  onSearchFocused,
  onOpenInBrowser,
}: {
  source: FileSource
  files: readonly WorkspaceFile[]
  tabs: FileTabs
  wide: boolean
  readOnly?: boolean
  toolbar?: ReactNode
  searchFocus?: boolean
  onSearchFocused?: () => void
  onOpenInBrowser?: (path: string) => void
}) {
  const [query, setQuery] = useState('')
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const [treeOpen, setTreeOpen] = useState(wide || !tabs.active)
  const [sources, setSources] = useState<Record<string, boolean>>({})
  const search = useRef<HTMLInputElement>(null)
  const fresh = useFresh(files)
  const entries = useMemo(() => filterTree(treeOf(files), query), [files, query])
  const { active, docs } = tabs
  const doc = active ? docs[active] : undefined
  const kind = active ? kindOf(active) : 'code'
  const treeShown = treeOpen || !active
  const treeOnly = !wide && treeShown
  const text = doc && !isMissing(doc) && doc.content !== null
  const asCode = active ? (sources[active] ?? !hasRenderedView(kind)) : true

  useEffect(() => {
    if (active && !wide) setTreeOpen(false)
  }, [active, wide])

  useEffect(() => {
    if (!searchFocus) return
    setTreeOpen(true)
    requestAnimationFrame(() => search.current?.focus())
    onSearchFocused?.()
  }, [searchFocus, onSearchFocused])

  const open = (path: string) => {
    tabs.open(path)
    if (!wide) setTreeOpen(false)
  }
  const toggle = (path: string) =>
    setClosed((before) => {
      const next = new Set(before)
      if (!next.delete(path)) next.add(path)
      return next
    })
  const shown = query
    ? entries
    : entries.filter((entry) => ![...closed].some((dir) => entry.path.startsWith(`${dir}/`)))

  const panel = (
    <div className="w-files">
      {treeShown ? (
        <nav
          className={treeOnly ? 'w-tree full' : 'w-tree'}
          aria-label={say('Arquivos do projeto', 'Project files')}
        >
          <div className="w-search">
            <MagnifyingGlass size={14} weight="bold" aria-hidden="true" />
            <input
              ref={search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setQuery('')
                const first = entries.find((entry) => !entry.dir)
                if (event.key === 'Enter' && first) open(first.path)
              }}
              placeholder={say('Buscar arquivo', 'Find a file')}
              aria-label={say('Buscar arquivo', 'Find a file')}
              spellCheck={false}
            />
            {query ? (
              <button
                type="button"
                className="w-icon"
                onClick={() => setQuery('')}
                aria-label={say('Limpar a busca', 'Clear the search')}
              >
                <X size={14} weight="bold" />
              </button>
            ) : readOnly ? null : (
              <kbd className="w-kbd">{shortcut('P')}</kbd>
            )}
          </div>
          <div className="w-scroll w-tree-list">
            {shown.map((entry) => {
              const Mark = entry.dir
                ? closed.has(entry.path) && !query
                  ? CaretRight
                  : CaretDown
                : iconOf(entry.path)
              return (
                <button
                  key={entry.path}
                  type="button"
                  className={entry.path === active ? 'w-row on' : 'w-row'}
                  style={{ paddingLeft: 8 + (entry.path.split('/').length - 1) * 16 }}
                  aria-expanded={entry.dir ? !closed.has(entry.path) || Boolean(query) : undefined}
                  aria-current={entry.path === active ? 'true' : undefined}
                  onClick={() => (entry.dir ? toggle(entry.path) : open(entry.path))}
                  title={entry.path}
                >
                  <Mark size={14} weight="bold" aria-hidden="true" />
                  <Highlight text={nameOf(entry.path)} query={query} />
                  {fresh.has(entry.path) ? (
                    <i className="e-dot agent" role="img" aria-label={say('Mudou agora', 'Just changed')} />
                  ) : null}
                </button>
              )
            })}
            {files.length > 0 && shown.length === 0 ? (
              <p className="w-meta">{say(`Nenhum arquivo com “${query}”.`, `No file matches “${query}”.`)}</p>
            ) : null}
          </div>
        </nav>
      ) : null}
      {treeOnly ? null : (
        <div className="w-view">
          <div className="w-tabs">
            <button
              type="button"
              className="w-icon"
              onClick={() => setTreeOpen(!treeOpen)}
              aria-label={
                treeShown
                  ? say('Esconder a lista de arquivos', 'Hide the file list')
                  : say('Mostrar a lista de arquivos', 'Show the file list')
              }
              title={
                treeShown
                  ? say('Esconder a lista de arquivos', 'Hide the file list')
                  : say('Mostrar a lista de arquivos', 'Show the file list')
              }
            >
              <SidebarSimple size={16} weight="bold" />
            </button>
            {tabs.tabs.map((path) => {
              const Mark = iconOf(path)
              return (
                <div key={path} className={path === active ? 'w-tab on' : 'w-tab'}>
                  <button
                    type="button"
                    onClick={() => tabs.activate(path)}
                    aria-current={path === active ? 'true' : undefined}
                    title={path}
                  >
                    <Mark size={14} weight="bold" aria-hidden="true" />
                    <span>{nameOf(path)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => tabs.close(path)}
                    aria-label={say(`Fechar ${nameOf(path)}`, `Close ${nameOf(path)}`)}
                  >
                    <X size={12} weight="bold" />
                  </button>
                </div>
              )
            })}
          </div>
          {active ? (
            <>
              <div className="w-path">
                <code title={active}>{active}</code>
                {kind === 'html' && text && onOpenInBrowser ? (
                  <button type="button" className="e-btn e-btn-quiet" onClick={() => onOpenInBrowser(active)}>
                    <Browser size={14} weight="bold" /> {say('Abrir no navegador', 'Open in the browser')}
                  </button>
                ) : null}
                {hasRenderedView(kind) && text ? (
                  <fieldset className="w-modes" aria-label={say('Como mostrar', 'How to show it')}>
                    {[false, true].map((value) => (
                      <button
                        key={String(value)}
                        type="button"
                        aria-pressed={asCode === value}
                        onClick={() => setSources((all) => ({ ...all, [active]: value }))}
                      >
                        {value
                          ? readOnly
                            ? say('Código', 'Code')
                            : say('Editar', 'Edit')
                          : say('Ver', 'View')}
                      </button>
                    ))}
                  </fieldset>
                ) : null}
                {asCode && text && !readOnly ? (
                  <span className="w-state" role="status">
                    <i className={saveDot[tabs.saved]} />
                    {saveText()[tabs.saved]}
                  </span>
                ) : null}
              </div>
              <Viewer
                source={source}
                path={active}
                doc={doc}
                asCode={asCode}
                tabs={tabs}
                readOnly={readOnly}
              />
            </>
          ) : (
            <Empty icon={FileCode} title={say('Escolha um arquivo', 'Choose a file')} />
          )}
        </div>
      )}
    </div>
  )
  return toolbar ? (
    <div className="w-pane">
      {toolbar}
      {panel}
    </div>
  ) : (
    panel
  )
}
