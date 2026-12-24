import { WarningCircle } from '@phosphor-icons/react'
import { useRef, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { interpolate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { PageHeader } from '../../shell/page-header.js'
import { AllSaved } from '../../ui/all-saved.js'
import { Button } from '../../ui/button.js'
import { ChoiceGroup } from '../../ui/choice-group.js'
import { Input } from '../../ui/input.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Select } from '../../ui/select.js'
import { PagesCodeSection } from '../careers/pages-section.js'
import {
  type BrandDraft,
  brandProblems,
  draftOf,
  inputOf,
  normalizeHex,
  previewOf,
  sameDraft,
} from './brand-form.js'
import { messages } from './messages.js'
import { SettingsTabs } from './settings-tabs.js'
import {
  type Brand,
  type BrandInput,
  type BrandView,
  type ImageSlot,
  imageAccept,
  imageLimit,
  loadBrand,
  removeBrandImage,
  saveBrand,
  uploadBrandImage,
} from './theme-api.js'

const t = messages.publicPage

export const canEditPublicPage = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export type BrandActions = {
  save: (input: BrandInput) => Promise<BrandView>
  upload: (slot: ImageSlot, file: File) => Promise<BrandView>
  remove: (slot: ImageSlot) => Promise<BrandView>
}

const liveActions: BrandActions = {
  save: (input) => saveBrand(input),
  upload: (slot, file) => uploadBrandImage(slot, file),
  remove: (slot) => removeBrandImage(slot),
}

const imageOf = (brand: Brand, slot: ImageSlot) =>
  slot === 'logo_light' ? brand.logo.light : slot === 'logo_dark' ? brand.logo.dark : brand.mark

const slotLabel: Record<ImageSlot, string> = {
  logo_light: t.identity.logoLight,
  logo_dark: t.identity.logoDark,
  mark: t.identity.mark,
}

function ImageSlotField({
  slot,
  brand,
  disabled,
  onFile,
  onRemove,
}: {
  slot: ImageSlot
  brand: Brand
  disabled: boolean
  onFile: (slot: ImageSlot, file: File) => void
  onRemove: (slot: ImageSlot) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const url = imageOf(brand, slot)
  const label = slotLabel[slot]
  const dark = slot === 'logo_dark' && url !== null
  return (
    <li className="pp-image">
      <span className={['pp-thumb', url ? 'has-image' : '', dark ? 'is-dark' : ''].filter(Boolean).join(' ')}>
        {url ? <img src={url} alt={interpolate(t.identity.imageAlt, { label, name: brand.name })} /> : null}
      </span>
      <span className="pp-image-text">
        <span className="pp-image-label">
          {label}
          {slot === 'logo_light' ? null : <span className="pp-optional"> · {t.identity.optional}</span>}
        </span>
        <span className="pp-image-hint">{t.identity.hint}</span>
      </span>
      <span className="pp-image-actions">
        <Button
          size="sm"
          variant="tertiary"
          disabled={disabled}
          aria-label={interpolate(t.identity.sendLabel, { label })}
          onClick={() => input.current?.click()}
        >
          {url ? t.identity.replace : t.identity.send}
        </Button>
        {url ? (
          <Button size="sm" variant="tertiary" disabled={disabled} onClick={() => onRemove(slot)}>
            {t.identity.remove}
          </Button>
        ) : null}
      </span>
      <input
        ref={input}
        className="e-drop-input"
        type="file"
        accept={imageAccept}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) onFile(slot, file)
        }}
      />
    </li>
  )
}

function ColourNote({ text, colour }: { text: string; colour: string }) {
  const [before, after] = text.split('{colour}')
  return (
    <p className="pp-colour-note">
      {before}
      <span className="pp-colour-value">
        <span className="pp-swatch is-small" aria-hidden="true" style={{ background: colour }} />
        {colour}
      </span>
      {after}
    </p>
  )
}

export function PublicPagePreview({
  draft,
  brand,
  initialPage = 'opening',
}: {
  draft: BrandDraft
  brand: Brand
  initialPage?: 'opening' | 'careers'
}) {
  const [page, setPage] = useState(initialPage)
  const preview = previewOf(draft, brand)
  const name = draft.name.trim() || brand.name
  const logo = brand.logo.light ? (
    <img className="pp-pub-logo" src={brand.logo.light} alt={name} />
  ) : (
    <span className="pp-pub-name">{name}</span>
  )
  const p = t.preview
  return (
    <section className="pp-preview" aria-labelledby="pp-preview-title">
      <header className="pp-preview-head">
        <h2 id="pp-preview-title">{p.heading}</h2>
        <ChoiceGroup
          label={p.pick}
          choices={[
            { id: 'opening', label: p.opening },
            { id: 'careers', label: p.careers },
          ]}
          value={page}
          onChange={setPage}
        />
      </header>
      <div className="pp-preview-pages" style={preview.style}>
        {page === 'opening' ? (
          <figure className="pp-window">
            <figcaption>{p.opening}</figcaption>
            <div className="pp-pub">
              {logo}
              <h3>{interpolate(p.openingTitle, { name })}</h3>
              <p>{p.openingText}</p>
              <span className="pp-pub-tags">
                <span>{p.place}</span>
                <span>{p.mode}</span>
              </span>
              <span className="pp-pub-cta">{p.apply}</span>
              <span className="pp-pub-link">{p.others}</span>
            </div>
          </figure>
        ) : (
          <figure className="pp-window">
            <figcaption>{p.careers}</figcaption>
            <div className="pp-pub is-careers">
              {logo}
              <h3>{p.careersTitle}</h3>
              <p>{interpolate(p.careersText, { name })}</p>
              <ul className="pp-pub-list is-card">
                {p.careersOpenings.map(([role, area]) => (
                  <li key={role}>
                    {role}
                    <span>{area}</span>
                  </li>
                ))}
              </ul>
              <span className="pp-pub-cta">{p.careersAll}</span>
            </div>
          </figure>
        )}
        <figure className="pp-window is-phone">
          <figcaption>{p.documents}</figcaption>
          <div className="pp-pub">
            {logo}
            <h3>{p.documentsTitle}</h3>
            <p>{p.documentsText}</p>
            <ul className="pp-pub-list">
              <li>
                {p.idCard}
                <span>{p.sent}</span>
              </li>
              <li>
                {p.taxId}
                <span>{p.sent}</span>
              </li>
              <li>{p.address}</li>
            </ul>
            <span className="pp-pub-cta is-wide">{p.upload}</span>
            <span className="pp-pub-link">{p.help}</span>
          </div>
        </figure>
      </div>
    </section>
  )
}

export function PublicPageBody({
  view,
  canEdit,
  actions = liveActions,
}: {
  view: BrandView
  canEdit: boolean
  actions?: BrandActions
}) {
  const [current, setCurrent] = useState(view)
  const [draft, setDraft] = useState(() => draftOf(view.theme))
  const [touched, setTouched] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [state, setState] = useState<'idle' | 'busy' | 'saved' | 'failed' | 'image_failed'>('idle')
  const saved = draftOf(current.theme)
  const dirty = !sameDraft(draft, saved)
  const problems = touched ? brandProblems(draft) : {}
  const preview = previewOf(draft, current.theme)
  const busy = state === 'busy'
  const disabled = !canEdit || busy
  const change = (patch: Partial<BrandDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }))
    if (state !== 'busy') setState('idle')
  }

  const run = async (work: () => Promise<BrandView>, failure: 'failed' | 'image_failed') => {
    setState('busy')
    try {
      const next = await work()
      setCurrent(next)
      return next
    } catch {
      setState(failure)
      return null
    }
  }

  const save = async () => {
    setTouched(true)
    const input = inputOf(draft)
    if (!input) return
    const next = await run(() => actions.save(input), 'failed')
    if (!next) return
    setDraft(draftOf(next.theme))
    setTouched(false)
    setState('saved')
  }

  const upload = async (slot: ImageSlot, file: File) => {
    if (file.size > imageLimit) {
      setState('image_failed')
      return
    }
    if (await run(() => actions.upload(slot, file), 'image_failed')) setState('idle')
  }

  const remove = async (slot: ImageSlot) => {
    if (await run(() => actions.remove(slot), 'failed')) setState('idle')
  }

  const colourError = (field: 'primary' | 'accent' | 'onPrimary') => {
    const problem = problems[field]
    return problem === 'required' ? t.colours.required : problem === 'hex' ? t.colours.hex : undefined
  }

  const fontOptions = (['figtree', 'fraunces', 'system'] as const).map((id) => ({
    value: id,
    label: t.type.fonts[id],
  }))

  return (
    <div className="pp">
      <div className="pp-form">
        <ModelHead title={t.title} summary={t.lead} />
        {canEdit ? null : <p className="pp-note">{t.readOnly}</p>}
        <section className="pp-section" aria-labelledby="pp-identity">
          <h2 id="pp-identity">{t.identity.heading}</h2>
          <label className="e-field" htmlFor="pp-name">
            <span className="e-label">{t.identity.name}</span>
            <Input
              id="pp-name"
              value={draft.name}
              maxLength={80}
              disabled={disabled}
              aria-invalid={problems.name ? true : undefined}
              onChange={(event) => change({ name: event.target.value })}
            />
            {problems.name ? (
              <span className="e-field-error">
                <WarningCircle weight="fill" aria-hidden="true" />
                {t.nameRequired}
              </span>
            ) : null}
          </label>
          <ul className="pp-images">
            {(['logo_light', 'logo_dark', 'mark'] as const).map((slot) => (
              <ImageSlotField
                key={slot}
                slot={slot}
                brand={current.theme}
                disabled={disabled}
                onFile={(s, file) => void upload(s, file)}
                onRemove={(s) => void remove(s)}
              />
            ))}
          </ul>
          {state === 'image_failed' ? (
            <p className="pp-problem" role="alert">
              <WarningCircle aria-hidden="true" />
              {t.identity.imageFailed}
            </p>
          ) : null}
        </section>
        <section className="pp-section" aria-labelledby="pp-colours">
          <h2 id="pp-colours">{t.colours.heading}</h2>
          <p className="pp-section-lead">{t.colours.lead}</p>
          <div className="pp-pair">
            {(['primary', 'accent', 'onPrimary'] as const).map((field) => {
              const value = draft[field]
              const swatch = normalizeHex(value) ?? (field === 'onPrimary' ? preview.onAction : null)
              const error = colourError(field)
              return (
                <label key={field} className="e-field" htmlFor={`pp-${field}`}>
                  <span className="e-label">
                    {t.colours[field]}
                    {field === 'primary' ? null : (
                      <span className="pp-optional"> · {t.colours.optional}</span>
                    )}
                  </span>
                  <span className="pp-colour">
                    <span
                      className="pp-swatch"
                      aria-hidden="true"
                      style={swatch ? { background: swatch } : undefined}
                    />
                    <Input
                      id={`pp-${field}`}
                      value={value}
                      maxLength={7}
                      spellCheck={false}
                      autoComplete="off"
                      placeholder={
                        field === 'primary' ? '#26326B' : field === 'onPrimary' ? preview.onAction : undefined
                      }
                      disabled={disabled}
                      aria-invalid={error ? true : undefined}
                      onChange={(event) => change({ [field]: event.target.value })}
                    />
                  </span>
                  {error ? (
                    <span className="e-field-error">
                      <WarningCircle weight="fill" aria-hidden="true" />
                      {error}
                    </span>
                  ) : null}
                </label>
              )
            })}
          </div>
          {preview.adjusted && normalizeHex(draft.primary) ? (
            <ColourNote text={t.colours.adjusted} colour={preview.actionText} />
          ) : null}
          {normalizeHex(draft.primary) && (!draft.onPrimary.trim() || preview.onPrimaryIgnored) ? (
            <ColourNote
              text={preview.onPrimaryIgnored ? t.colours.onPrimaryIgnored : t.colours.onPrimaryAuto}
              colour={preview.onAction}
            />
          ) : null}
          <div className="e-field">
            <span className="e-label" id="pp-neutral">
              {t.colours.neutral}
            </span>
            <ChoiceGroup
              label={t.colours.neutral}
              choices={(['cool', 'warm', 'pure'] as const).map((id) => ({
                id,
                label: t.colours.neutrals[id],
              }))}
              value={draft.neutral}
              disabled={disabled}
              onChange={(neutral) => change({ neutral })}
            />
          </div>
        </section>
        <section className="pp-section" aria-labelledby="pp-type">
          <h2 id="pp-type">{t.type.heading}</h2>
          <div className="pp-pair">
            <Select
              label={t.type.font}
              options={fontOptions}
              value={draft.font}
              disabled={disabled}
              onChange={(font) => change({ font })}
            />
            <Select
              label={t.type.displayFont}
              options={fontOptions}
              value={draft.displayFont}
              disabled={disabled}
              onChange={(displayFont) => change({ displayFont })}
            />
          </div>
          <div className="e-field">
            <span className="e-label">{t.type.radius}</span>
            <ChoiceGroup
              label={t.type.radius}
              choices={(['sharp', 'soft', 'round'] as const).map((id) => ({ id, label: t.type.radii[id] }))}
              value={draft.radius}
              disabled={disabled}
              onChange={(radius) => change({ radius })}
            />
          </div>
        </section>
        {canEdit ? <PagesCodeSection /> : null}
        {canEdit ? (
          <div className="pp-actions">
            {state === 'failed' ? (
              <p className="pp-problem" role="alert">
                <WarningCircle aria-hidden="true" />
                {t.failed}
              </p>
            ) : null}
            {dirty || busy ? (
              <>
                <Button
                  disabled={busy}
                  onClick={() => {
                    setDraft(saved)
                    setTouched(false)
                    setState('idle')
                  }}
                >
                  {t.discard}
                </Button>
                <Button variant="primary" disabled={busy} onClick={() => void save()}>
                  {busy ? t.saving : t.save}
                </Button>
              </>
            ) : (
              <AllSaved />
            )}
          </div>
        ) : null}
      </div>
      <div className={previewOpen ? 'pp-preview-slot is-open' : 'pp-preview-slot'}>
        <Button
          className="pp-preview-toggle"
          aria-expanded={previewOpen}
          onClick={() => setPreviewOpen((open) => !open)}
        >
          {previewOpen ? t.hidePreview : t.showPreview}
        </Button>
        <PublicPagePreview draft={draft} brand={current.theme} />
      </div>
    </div>
  )
}

export function PublicPagePage() {
  const session = useSession()
  const resource = useResource(loadBrand)
  return (
    <>
      <PageHeader title={messages.title} />
      <SettingsTabs />
      <div className="e-body pp-page-body">
        <ResourceView
          resource={resource}
          loading={t.loading}
          shape="editor"
          heading
          rows={3}
          error={t.failure}
        >
          {(view) => <PublicPageBody view={view} canEdit={canEditPublicPage(session)} />}
        </ResourceView>
      </div>
    </>
  )
}
