import { useCallback, useState } from 'react'
import {
  type PayView,
  type SalaryInput,
  type SalaryReason,
  salaryChange,
  salaryReasons,
} from '../../../../src/profile/pay.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { Button } from '../../ui/button.js'
import { DatePicker } from '../../ui/date-picker.js'
import { Dialog } from '../../ui/dialog.js'
import { HelpTip } from '../../ui/help-tip.js'
import { Select } from '../../ui/select.js'
import { numericDate } from '../time/format.js'
import { FormShell } from './form-shell.js'
import { formatMoney, formatPercent, parseMoney } from './format.js'
import { Part } from './leader-view.js'
import { messages as peopleMessages } from './messages.js'
import { codeOf, loadPay, removeSalary, saveSalary } from './records-api.js'
import { messages } from './records-messages.js'
import { RemoveButton } from './remove-button.js'
import { TextField } from './text-field.js'

const text = messages.pay

type Draft = { effectiveDate: string | null; amount: string; reason: SalaryReason | null }
type Problems = Partial<Record<keyof Draft, string>>

export function readSalaryDraft(draft: Draft): { input: SalaryInput } | { problems: Problems } {
  const { effectiveDate, reason } = draft
  const amount = parseMoney(draft.amount)
  if (effectiveDate && amount && reason) return { input: { effectiveDate, amount, reason } }
  return {
    problems: {
      ...(effectiveDate ? {} : { effectiveDate: text.errors.date }),
      ...(amount ? {} : { amount: text.errors.amount }),
      ...(reason ? {} : { reason: text.errors.reason }),
    },
  }
}

export function amountHint(typed: string, current: string | undefined): string {
  const amount = parseMoney(typed)
  if (!amount) return text.amountHint
  const change = salaryChange(amount, current)
  if (change === null) return formatMoney(amount)
  return change === 0
    ? interpolate(text.amountSame, { amount: formatMoney(amount) })
    : interpolate(text.amountRead, { amount: formatMoney(amount), change: formatPercent(change) })
}

export function SalaryForm({
  pay,
  save,
  onClose,
}: {
  pay: PayView
  save: (input: SalaryInput) => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Draft>({ effectiveDate: null, amount: '', reason: null })
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }))
  const reading = readSalaryDraft(draft)
  const problems = checked && 'problems' in reading ? reading.problems : {}
  const submit = async () => {
    setChecked(true)
    if ('problems' in reading) return
    setBusy(true)
    setProblem(null)
    try {
      await save(reading.input)
      onClose()
    } catch (error) {
      const code = codeOf(error)
      setProblem(code === 'failed' ? messages.failed : text.errors[code])
      setBusy(false)
    }
  }
  return (
    <FormShell busy={busy} problem={problem} submit={text.save} onSubmit={submit} onCancel={onClose}>
      <DatePicker
        label={text.date}
        max={pay.latestDate}
        value={draft.effectiveDate}
        error={problems.effectiveDate}
        onChange={(effectiveDate) => set({ effectiveDate })}
      />
      <TextField
        label={text.amount}
        hint={amountHint(draft.amount, pay.current?.amount)}
        inputMode="decimal"
        maxLength={16}
        value={draft.amount}
        error={problems.amount}
        onChange={(amount) => set({ amount })}
      />
      <Select
        label={text.reason}
        placeholder={text.reasonPlaceholder}
        value={draft.reason}
        error={problems.reason}
        options={salaryReasons.map((reason) => ({ value: reason, label: text.reasons[reason] }))}
        onChange={(reason) => set({ reason })}
      />
    </FormShell>
  )
}

export function CurrentPay({ pay }: { pay: PayView }) {
  if (!pay.current) return <p className="pp-note">{pay.canRecord ? text.emptyToRecord : text.empty}</p>
  return (
    <div className="pp-stat">
      <b className="pp-stat-value e-num">{formatMoney(pay.current.amount)}</b>
      {pay.current.effectiveDate ? (
        <span className="pp-note">
          {interpolate(text.since, { date: formatCalendarDate(pay.current.effectiveDate, 'long') })}
        </span>
      ) : null}
    </div>
  )
}

export function PayHistory({
  pay,
  onRecord,
  onRemove,
}: {
  pay: PayView
  onRecord: () => void
  onRemove: (entryId: string) => Promise<void>
}) {
  if (!pay.canRecord && pay.entries.length === 0) return null
  return (
    <section className="pp-section" aria-labelledby="pp-pay-history">
      <div className="pp-h-row">
        <h2 className="pp-h" id="pp-pay-history">
          {text.title}
        </h2>
        {pay.canRecord ? (
          <Button size="sm" onClick={onRecord}>
            {text.record}
          </Button>
        ) : null}
      </div>
      {pay.entries.length === 0 ? null : (
        <table className="e-tbl pp-table pp-pay">
          <thead>
            <tr>
              <th scope="col">{text.columns.from}</th>
              <th scope="col">{text.columns.amount}</th>
              <th scope="col">{text.columns.change}</th>
              <th scope="col">{text.columns.reason}</th>
              {pay.canRecord ? (
                <th scope="col">
                  <span className="e-visually-hidden">{text.columns.actions}</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {pay.entries.map((entry) => (
              <tr key={entry.id}>
                <td className="e-num">
                  {entry.effectiveDate ? numericDate(entry.effectiveDate) : text.noDate}
                </td>
                <td className="e-num" data-label={text.columns.amount}>
                  {formatMoney(entry.amount)}
                </td>
                <td className="e-num" data-label={text.columns.change}>
                  {entry.change === null ? text.first : formatPercent(entry.change)}
                </td>
                <td data-label={text.columns.reason}>
                  {entry.reason ? text.reasons[entry.reason] : text.noReason}
                </td>
                {pay.canRecord ? (
                  <td className="pp-pay-action">
                    <RemoveButton
                      label={interpolate(text.removeLabel, { amount: formatMoney(entry.amount) })}
                      title={text.confirmRemove.title}
                      text={text.confirmRemove.text}
                      onRemove={() => onRemove(entry.id)}
                    />
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function PayTab({ personId, session }: { personId: string; session: Session }) {
  const load = useCallback((signal: AbortSignal) => loadPay(personId, session)(signal), [personId, session])
  const resource = useResource(load, { live: true })
  const [recording, setRecording] = useState(false)
  const close = () => setRecording(false)
  return (
    <>
      <Part
        id="pay"
        copy={{ ...text, title: text.current }}
        help={<HelpTip label={peopleMessages.person.whoSees} text={text.whoSees} />}
        resource={resource}
        shape="stat"
      >
        {(pay) => <CurrentPay pay={pay} />}
      </Part>
      {resource.status === 'ready' ? (
        <PayHistory
          pay={resource.data}
          onRecord={() => setRecording(true)}
          onRemove={(entryId) => removeSalary(personId, session, entryId)}
        />
      ) : null}
      <Dialog
        open={recording}
        onClose={close}
        title={text.recordTitle}
        description={text.recordText}
        className="pp-dialog"
      >
        {recording && resource.status === 'ready' ? (
          <SalaryForm
            pay={resource.data}
            save={(input) => saveSalary(personId, session, input)}
            onClose={close}
          />
        ) : null}
      </Dialog>
    </>
  )
}
