import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useState } from 'react'
import { Button } from '../../ui/button.js'
import { Checkbox } from '../../ui/checkbox.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { Select } from '../../ui/select.js'
import {
  BuildError,
  type BuildItem,
  type ItemInput,
  type ItemKind,
  lastDay,
  maxSurveyQuestions,
} from './build-api.js'
import { buildMessages } from './build-messages.js'
import { embedUrl } from './embed.js'
import { TextField } from './form-field.js'
import { newRow, type QuestionRow, QuestionRows } from './question-rows.js'
import { surveyMessages } from './survey-messages.js'
import { VideoUpload } from './video-upload.js'

const t = buildMessages.item

export type ItemDraft = {
  kind: ItemKind
  url: string
  source: 'link' | 'file'
  file: string | null
  title: string
  detail: string
  trackId: string | null
  day: string
  minutes: string
  required: boolean
  questions: QuestionRow[]
}

const { starter } = surveyMessages

const questionsOf = (kind: ItemKind, item: BuildItem | null): QuestionRow[] => {
  if (item) return item.questions.map(({ id, text, kind: answer }) => ({ key: id, text, kind: answer }))
  return kind === 'survey' ? starter.questions.map((question) => newRow(question.kind, question.text)) : []
}

export const draftOf = (kind: ItemKind, item: BuildItem | null): ItemDraft => ({
  kind,
  url: item?.url ?? '',
  source: item?.file ? 'file' : 'link',
  file: item?.file ?? null,
  title: item?.title ?? (kind === 'survey' ? starter.title : ''),
  detail: item?.detail ?? '',
  trackId: item?.linkedTrackId ?? null,
  day: String(item?.day ?? (kind === 'survey' ? 5 : 1)),
  minutes: item?.minutes ? String(item.minutes) : '',
  required: item?.required ?? kind !== 'material',
  questions: questionsOf(kind, item),
})

type Problems = Partial<Record<'url' | 'file' | 'title' | 'minutes' | 'day' | 'track' | 'questions', string>>

const whole = (value: string, max: number) => {
  const number = /^\d{1,3}$/.test(value.trim()) ? Number(value) : 0
  return number >= 1 && number <= max ? number : null
}

const secure = (address: string) => URL.canParse(address) && new URL(address).protocol === 'https:'

export function readItem(draft: ItemDraft, dated: boolean): { input: ItemInput } | { problems: Problems } {
  const problems: Problems = {}
  const day = whole(draft.day, lastDay)
  const minutes = whole(draft.minutes, 600)
  const url = draft.url.trim()
  const title = draft.title.trim()
  const stored = draft.kind === 'video' && draft.source === 'file'
  if (dated && day === null) problems.day = t.problems.day
  if (draft.kind === 'track') {
    if (!draft.trackId) problems.track = t.problems.track
  } else {
    if (stored && !draft.file) problems.file = t.upload.missing
    if (draft.kind !== 'survey' && !stored && !secure(url)) problems.url = t.problems.url
    if (!title) problems.title = t.problems.title
  }
  if (
    draft.kind === 'survey' &&
    (draft.questions.length === 0 || draft.questions.some((question) => !question.text.trim()))
  )
    problems.questions = surveyMessages.form.problem
  if (draft.kind === 'video' && minutes === null) problems.minutes = t.problems.minutes
  if (Object.keys(problems).length > 0) return { problems }
  const base = { required: draft.required, ...(dated && day ? { day } : {}) }
  if (draft.kind === 'track') return { input: { ...base, kind: 'track', trackId: draft.trackId ?? '' } }
  const detail = draft.detail.trim()
  const titled = { ...base, title, ...(detail ? { detail } : {}) }
  if (draft.kind === 'survey') {
    const questions = draft.questions.map(({ key, text, kind }) => ({
      ...(key.startsWith('new-') ? {} : { id: key }),
      text: text.trim(),
      kind,
    }))
    return { input: { ...titled, kind: 'survey', questions } }
  }
  if (draft.kind === 'material') return { input: { ...titled, url, kind: 'material' } }
  const place = stored ? { file: draft.file ?? '' } : { url }
  return { input: { ...titled, ...place, kind: 'video', minutes: minutes ?? 1 } }
}

const videoHint = (url: string) => {
  if (!secure(url.trim())) return t.videoHint
  return embedUrl(url.trim()) ? t.videoInside : t.videoOutside
}

const reasonOf = (error: unknown) =>
  (error instanceof BuildError ? t.codes[error.code] : undefined) ?? buildMessages.failed

export function ItemForm({
  kind,
  item,
  dated,
  tracks,
  uploads = false,
  save,
  remove,
  onClose,
}: {
  kind: ItemKind
  item: BuildItem | null
  dated: boolean
  tracks: readonly { id: string; title: string }[]
  uploads?: boolean
  save: (input: ItemInput) => Promise<void>
  remove: () => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState(() => draftOf(kind, item))
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const [notRemoved, setNotRemoved] = useState<string | null>(null)
  const reading = readItem(draft, dated)
  const problems = checked && 'problems' in reading ? reading.problems : {}
  const set = (patch: Partial<ItemDraft>) => setDraft((current) => ({ ...current, ...patch }))

  const run = async (work: () => Promise<void>, fail: (reason: string | null) => void) => {
    setBusy(true)
    fail(null)
    try {
      await work()
      onClose()
    } catch (error) {
      fail(reasonOf(error))
      setBusy(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setChecked(true)
    if (busy || sending || 'problems' in reading) return
    void run(() => save(reading.input), setFailure)
  }

  return (
    <form className="lr-form" noValidate onSubmit={submit}>
      {kind === 'track' ? (
        <Select
          label={t.track}
          placeholder={t.trackPlaceholder}
          value={draft.trackId}
          error={problems.track}
          options={(item?.linkedTrackId
            ? [{ id: item.linkedTrackId, title: item.title }, ...tracks]
            : tracks
          ).map((track) => ({ value: track.id, label: track.title }))}
          onChange={(trackId) => set({ trackId })}
        />
      ) : (
        <>
          {kind === 'video' && (uploads || item?.file) ? (
            <div className="lr-field">
              <span className="e-label" aria-hidden="true">
                {t.source}
              </span>
              <ChoiceGroup
                label={t.source}
                value={draft.source}
                disabled={sending}
                choices={[
                  { id: 'link', label: t.sources.link },
                  { id: 'file', label: t.sources.file },
                ]}
                onChange={(source) => set({ source })}
              />
            </div>
          ) : null}
          {kind === 'video' && draft.source === 'file' ? (
            <VideoUpload
              file={draft.file}
              error={problems.file}
              onSending={setSending}
              onFile={(file, minutes) =>
                setDraft((current) => ({
                  ...current,
                  file,
                  minutes: minutes === null ? current.minutes : String(minutes),
                }))
              }
            />
          ) : kind === 'survey' ? null : (
            <TextField
              label={kind === 'video' ? t.videoUrl : t.materialUrl}
              type="url"
              hint={kind === 'video' ? videoHint(draft.url) : t.materialHint}
              maxLength={500}
              value={draft.url}
              error={problems.url}
              onChange={(url) => set({ url })}
            />
          )}
          <TextField
            label={t.title}
            maxLength={120}
            value={draft.title}
            error={problems.title}
            onChange={(title) => set({ title })}
          />
          <TextField
            label={t.detail}
            maxLength={300}
            value={draft.detail}
            onChange={(detail) => set({ detail })}
          />
          {kind === 'survey' ? (
            <QuestionRows
              withKind
              rows={draft.questions}
              max={maxSurveyQuestions}
              help={item ? surveyMessages.form.keepHelp : undefined}
              error={problems.questions}
              onChange={(questions) => set({ questions })}
            />
          ) : null}
        </>
      )}
      {dated || kind === 'video' ? (
        <div className="lr-form-pair">
          {dated ? (
            <TextField
              label={t.day}
              hint={t.dayHint}
              inputMode="numeric"
              maxLength={3}
              value={draft.day}
              error={problems.day}
              onChange={(day) => set({ day })}
            />
          ) : null}
          {kind === 'video' ? (
            <TextField
              label={t.minutes}
              inputMode="numeric"
              maxLength={3}
              value={draft.minutes}
              error={problems.minutes}
              onChange={(minutes) => set({ minutes })}
            />
          ) : null}
        </div>
      ) : null}
      <Checkbox checked={draft.required} onChange={(required) => set({ required })}>
        {t.required}
      </Checkbox>
      {failure ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {failure}
        </p>
      ) : null}
      <div className="lr-form-actions">
        {item ? (
          <ConfirmPopover
            open={asking}
            onOpenChange={setAsking}
            trigger={
              <Button variant="quiet" className="lr-form-remove" disabled={busy}>
                {t.remove}
              </Button>
            }
            title={t.removeTitle}
            text={t.removeText}
            confirmLabel={t.remove}
            cancelLabel={buildMessages.cancel}
            tone="danger"
            busy={busy}
            error={notRemoved}
            onConfirm={() => void run(remove, setNotRemoved)}
          />
        ) : null}
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {buildMessages.cancel}
        </Button>
        <Button
          type="submit"
          variant="primary"
          disabled={busy || sending}
          title={sending ? t.upload.wait : undefined}
        >
          {busy ? t.saving : item ? t.save : t.add}
        </Button>
      </div>
    </form>
  )
}
