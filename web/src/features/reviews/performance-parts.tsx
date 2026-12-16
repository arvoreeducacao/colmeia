import { useId } from 'react'
import { levels } from '../../../../src/reviews/performance/model.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { HelpTip } from '../../ui/help-tip.js'
import type { Cell, Evidence } from './performance-api.js'
import { performanceMessages } from './performance-messages.js'

const text = performanceMessages
const columns = levels
const rows = [...levels].reverse()

export const cellLabel = (cell: Cell) =>
  interpolate(text.nineBox.position, {
    performance: text.level[cell.performance].toLowerCase(),
    culture: text.level[cell.culture].toLowerCase(),
  })

const sameCell = (a: Cell | null, b: Cell) =>
  a !== null && a.performance === b.performance && a.culture === b.culture

export function NineBox({
  proposed,
  calibrated,
  onPick,
  disabled,
}: {
  proposed: Cell | null
  calibrated: Cell | null
  onPick?: (cell: Cell) => void
  disabled?: boolean
}) {
  const titleId = useId()
  const final = calibrated ?? proposed
  return (
    <section className="pf-box" aria-labelledby={titleId}>
      <h3 className="pf-side-h" id={titleId}>
        {text.nineBox.title}
        <HelpTip label={text.nineBox.title} text={text.nineBox.help} align="end" />
      </h3>
      <div className="pf-grid-wrap">
        <span className="pf-axis pf-axis-y" aria-hidden="true">
          {text.axis.culture}
        </span>
        <fieldset className="pf-grid">
          <legend className="e-visually-hidden">{text.nineBox.grid}</legend>
          {rows.flatMap((culture) =>
            columns.map((performance) => {
              const cell = { performance, culture }
              const label = interpolate(text.nineBox.cell, {
                performance: text.level[performance].toLowerCase(),
                culture: text.level[culture].toLowerCase(),
              })
              const isFinal = sameCell(final, cell)
              const isProposed = sameCell(proposed, cell)
              const marks = [
                isProposed ? text.nineBox.proposed : null,
                sameCell(calibrated, cell) ? text.nineBox.calibrated : null,
              ].filter(Boolean)
              const name = marks.length ? `${label}, ${marks.join(', ')}` : label
              const className = [
                'pf-cell',
                isFinal ? 'on' : '',
                isProposed && !isFinal ? 'was' : '',
                onPick ? 'pick' : '',
              ]
                .filter(Boolean)
                .join(' ')
              return onPick ? (
                <button
                  key={`${performance}-${culture}`}
                  type="button"
                  className={className}
                  aria-label={name}
                  aria-pressed={isFinal}
                  disabled={disabled}
                  onClick={() => onPick(cell)}
                >
                  {isFinal ? <span className="pf-dot" aria-hidden="true" /> : null}
                </button>
              ) : (
                <span key={`${performance}-${culture}`} className={className} role="img" aria-label={name}>
                  {isFinal ? <span className="pf-dot" aria-hidden="true" /> : null}
                </span>
              )
            }),
          )}
        </fieldset>
        <span className="pf-axis pf-axis-x" aria-hidden="true">
          {text.axis.performance}
        </span>
      </div>
      {final ? (
        <p className="pf-box-caption">
          <b>{cellLabel(final)}</b>
          {calibrated && proposed && !sameCell(calibrated, proposed) ? (
            <span className="e-muted">{interpolate(text.nineBox.moved, { cell: cellLabel(proposed) })}</span>
          ) : null}
        </p>
      ) : (
        <p className="pp-note pf-box-caption">{text.nineBox.empty}</p>
      )}
    </section>
  )
}

export function EvidenceList({ items }: { items: readonly Evidence[] }) {
  if (items.length === 0) return null
  return (
    <ul className="pf-evidence">
      {items.map((item) => (
        <li key={`${item.kind}-${item.at}-${item.label}-${item.quote ?? ''}`}>
          <span className="pf-evidence-text">
            {item.quote ? <q>{item.quote}</q> : <span>{item.label}</span>}
          </span>
          <span className="pf-evidence-src e-muted">
            {[
              item.quote ? item.label : text.evidenceKind[item.kind],
              item.at ? formatCalendarDate(item.at.slice(0, 10)) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </li>
      ))}
    </ul>
  )
}
