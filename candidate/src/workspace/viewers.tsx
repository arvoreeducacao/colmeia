import {
  CaretDown,
  CaretRight,
  DownloadSimple,
  FileDashed,
  ImageBroken,
  WarningCircle,
} from '@phosphor-icons/react'
import { useMemo, useState } from 'react'
import { fileSize } from '../copy.js'
import { parseDelimited } from './file-kinds.js'
import { Empty } from './panels.js'

const MAX_ROWS = 2_000
const MAX_CHILDREN = 200
const count = new Intl.NumberFormat('pt-BR')
const plural = (total: number, one: string, many: string) =>
  `${count.format(total)} ${total === 1 ? one : many}`

export function Download({ href }: { href: string }) {
  return (
    <a className="e-btn" href={href} download>
      <DownloadSimple size={14} weight="bold" /> Baixar
    </a>
  )
}

export function TableView({ text, delimiter }: { text: string; delimiter: string }) {
  const { rows } = useMemo(() => parseDelimited(text, delimiter), [text, delimiter])
  const [header, ...body] = rows
  if (!header) return <Empty icon={FileDashed} title="O arquivo está vazio" />
  const shown = body.slice(0, MAX_ROWS).map((row, index) => ({ row, line: index + 1 }))
  const columns = shown.reduce((most, { row }) => Math.max(most, row.length), header.length)
  const places = Array.from({ length: columns }, (_, index) => index)
  return (
    <div className="w-pane">
      <div className="w-meta">
        <span>{plural(body.length, 'linha', 'linhas')}</span>
        <span>{plural(columns, 'coluna', 'colunas')}</span>
        {body.length > MAX_ROWS ? <span>mostrando as primeiras {count.format(MAX_ROWS)}</span> : null}
      </div>
      <div className="w-scroll">
        <table className="w-table">
          <thead>
            <tr>
              <th aria-label="Linha" />
              {places.map((place) => (
                <th key={place}>{header[place] ?? ''}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ row, line }) => (
              <tr key={line}>
                <td>{line}</td>
                {places.map((place) => {
                  const cell = row[place] ?? ''
                  return (
                    <td
                      key={place}
                      title={cell}
                      className={/^-?\d+([.,]\d+)?$/.test(cell.trim()) ? 'num' : undefined}
                    >
                      {cell}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

function JsonNode({ name, value, depth }: { name: string | null; value: Json; depth: number }) {
  const [open, setOpen] = useState(depth < 2)
  const [limit, setLimit] = useState(MAX_CHILDREN)
  const label = name === null ? '' : `${name}: `
  const indent = { paddingLeft: 16 + depth * 16 }
  if (value === null || typeof value !== 'object')
    return (
      <div className="w-json-row" style={{ paddingLeft: 34 + depth * 16 }}>
        {label}
        {JSON.stringify(value)}
      </div>
    )
  const list = Array.isArray(value)
  const entries: [string, Json][] = list
    ? value.map((item, index) => [String(index), item])
    : Object.entries(value)
  return (
    <>
      <button
        type="button"
        className="w-json-row"
        style={indent}
        onClick={() => setOpen(!open)}
        aria-expanded={open}
      >
        {open ? <CaretDown size={12} weight="bold" /> : <CaretRight size={12} weight="bold" />}
        {` ${label}`}
        <span className="w-count">
          {list ? plural(entries.length, 'item', 'itens') : plural(entries.length, 'campo', 'campos')}
        </span>
      </button>
      {open
        ? entries
            .slice(0, limit)
            .map(([key, child]) => <JsonNode key={key} name={key} value={child} depth={depth + 1} />)
        : null}
      {open && entries.length > limit ? (
        <button
          type="button"
          className="w-json-row"
          style={{ paddingLeft: 34 + depth * 16 }}
          onClick={() => setLimit(limit + MAX_CHILDREN)}
        >
          Mostrar mais {count.format(Math.min(MAX_CHILDREN, entries.length - limit))}
        </button>
      ) : null}
    </>
  )
}

export function JsonView({ text }: { text: string }) {
  const parsed = useMemo((): { value: Json } | null => {
    try {
      return { value: JSON.parse(text) as Json }
    } catch {
      return null
    }
  }, [text])
  if (!parsed)
    return (
      <Empty icon={WarningCircle} title="Este JSON tem um erro">
        <p>Abra em Editar para corrigir.</p>
      </Empty>
    )
  return (
    <div className="w-scroll w-json">
      <JsonNode name={null} value={parsed.value} depth={0} />
    </div>
  )
}

export function ImageView({ src, name, size }: { src: string; name: string; size: number }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <Empty icon={ImageBroken} title="Não conseguimos mostrar esta imagem" />
  return (
    <div className="w-pane">
      <div className="w-meta">
        <span>{fileSize(size)}</span>
      </div>
      <div className="w-picture">
        <img src={src} alt={name} onError={() => setFailed(true)} />
      </div>
    </div>
  )
}
