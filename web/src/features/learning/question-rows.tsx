import { ArrowDown, ArrowUp, Plus, X } from '@phosphor-icons/react'
import { useId, useRef } from 'react'
import { interpolate } from '../../i18n/format.js'
import { useAutoGrow } from '../../ui/auto-grow.js'
import { Button } from '../../ui/button.js'
import { FieldNotes, useFieldIds } from '../../ui/field.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Textarea } from '../../ui/input.js'
import { Select } from '../../ui/select.js'
import { surveyMessages } from './survey-messages.js'
import './question-rows.css'

const t = surveyMessages.form

export type QuestionKind = 'score' | 'text'
export type QuestionRow = { key: string; text: string; kind: QuestionKind }

let created = 0
export const newRow = (kind: QuestionKind = 'text', text = ''): QuestionRow => {
  created += 1
  return { key: `new-${created}`, text, kind }
}

export function movedRows<Row>(rows: readonly Row[], index: number, by: -1 | 1): Row[] {
  const next = [...rows]
  const [row] = next.splice(index, 1)
  if (row !== undefined) next.splice(index + by, 0, row)
  return next
}

function QuestionText({
  label,
  value,
  onChange,
}: {
  label: string
  value: string
  onChange: (text: string) => void
}) {
  const ref = useAutoGrow(value)
  return (
    <Textarea
      ref={ref}
      className="qr-text"
      rows={1}
      aria-label={label}
      value={value}
      maxLength={200}
      autoComplete="off"
      onKeyDown={(event) => {
        if (event.key !== 'Enter') return
        event.preventDefault()
        event.currentTarget.form?.requestSubmit()
      }}
      onChange={(event) => onChange(event.target.value.replace(/\s*\n\s*/g, ' '))}
    />
  )
}

export function QuestionRows({
  legend = t.legend,
  rows,
  max,
  withKind = false,
  help,
  hideLegend = false,
  error,
  onChange,
}: {
  legend?: string
  rows: readonly QuestionRow[]
  max: number
  withKind?: boolean
  help?: string
  hideLegend?: boolean
  error?: string
  onChange: (rows: QuestionRow[]) => void
}) {
  const legendId = useId()
  const list = useRef<HTMLOListElement>(null)
  const ids = useFieldIds({ label: legend, error })
  const change = (key: string, patch: Partial<QuestionRow>) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)))
  const move = (index: number, by: -1 | 1) => {
    onChange(movedRows(rows, index, by))
    requestAnimationFrame(() => {
      const row = list.current?.children[index + by]
      const same = row?.querySelector<HTMLButtonElement>(`[data-move="${by}"]`)
      const target = same?.disabled ? row?.querySelector<HTMLButtonElement>(`[data-move="${-by}"]`) : same
      target?.focus()
    })
  }
  return (
    <fieldset className="qr" aria-labelledby={legendId} aria-describedby={ids.describedBy}>
      <p className={hideLegend ? 'e-visually-hidden' : 'qr-legend'} id={legendId}>
        {legend}
        {help ? <HelpTip label={t.keepHelpLabel} text={help} /> : null}
      </p>
      {rows.length > 0 ? (
        <ol className="qr-list" ref={list}>
          {rows.map((row, index) => (
            <li key={row.key} className={withKind ? 'qr-row has-kind' : 'qr-row'}>
              <QuestionText
                label={interpolate(t.question, { number: index + 1 })}
                value={row.text}
                onChange={(text) => change(row.key, { text })}
              />
              {withKind ? (
                <Select
                  label={interpolate(t.kindOf, { number: index + 1 })}
                  hideLabel
                  value={row.kind}
                  options={(['score', 'text'] as const).map((kind) => ({
                    value: kind,
                    label: t.kinds[kind],
                  }))}
                  onChange={(kind) => change(row.key, { kind: kind as QuestionKind })}
                />
              ) : null}
              <span className="qr-acts">
                {rows.length > 1
                  ? ([-1, 1] as const).map((by) => (
                      <Button
                        key={by}
                        variant="quiet"
                        size="sm"
                        data-move={by}
                        disabled={by < 0 ? index === 0 : index === rows.length - 1}
                        aria-label={interpolate(by < 0 ? t.up : t.down, { number: index + 1 })}
                        onClick={() => move(index, by)}
                      >
                        {by < 0 ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                      </Button>
                    ))
                  : null}
                <Button
                  variant="quiet"
                  size="sm"
                  aria-label={interpolate(t.remove, { number: index + 1 })}
                  onClick={() => onChange(rows.filter((item) => item.key !== row.key))}
                >
                  <X aria-hidden="true" />
                </Button>
              </span>
            </li>
          ))}
        </ol>
      ) : null}
      <FieldNotes ids={ids} error={error} />
      {rows.length < max ? (
        <Button
          variant="tertiary"
          size="sm"
          className="qr-add"
          onClick={() => onChange([...rows, newRow(withKind ? 'score' : 'text')])}
        >
          <Plus aria-hidden="true" />
          {t.add}
        </Button>
      ) : null}
    </fieldset>
  )
}
