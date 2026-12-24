import { Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { PageHeader } from '../../shell/page-header.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { formatDay } from '../recruiting/format.js'
import { messages as settings } from '../settings/messages.js'
import { SettingsTabs } from '../settings/settings-tabs.js'
import { useReloadable } from '../time/use-reloadable.js'
import { linkPlaces, loadQuickLinks, type QuickLink, removeQuickLink, saveQuickLink } from './api.js'
import { LinkForm } from './link-form.js'
import { quickLinksMessages } from './messages.js'
import { contractNames } from './own-links.js'

const t = quickLinksMessages.admin
const form = quickLinksMessages.form

export function LinksView({
  links,
  onAdd,
  onEdit,
}: {
  links: readonly QuickLink[]
  onAdd: () => void
  onEdit: (link: QuickLink) => void
}) {
  return (
    <div className="ql">
      <ModelHead
        title={t.title}
        summary={t.lead}
        actions={
          <Button variant="primary" onClick={onAdd}>
            <Plus aria-hidden="true" />
            {t.add}
          </Button>
        }
      />
      {linkPlaces.map((place) => {
        const own = links.filter((link) => link.place === place)
        return (
          <section key={place} className="mo-group" aria-labelledby={`ql-admin-${place}`}>
            <h3 className="mo-group-title ql-title" id={`ql-admin-${place}`}>
              {t.places[place]}
            </h3>
            <ul className="mo-list">
              {own.length === 0 ? <li className="mo-row is-empty">{t.none}</li> : null}
              {own.map((link) => (
                <li key={link.id} className="mo-row ql-admin-row">
                  <div className="mo-text">
                    <h4 className="mo-title">{link.title}</h4>
                    {link.note ? <p className="mo-muted">{link.note}</p> : null}
                  </div>
                  <span className="ql-cell">
                    {link.contracts.length > 0 ? contractNames(link.contracts) : quickLinksMessages.everyone}
                  </span>
                  <span className="mo-muted">
                    {interpolate(t.changed, { date: formatDay(link.updatedAt) })}
                  </span>
                  <Button
                    size="sm"
                    variant="tertiary"
                    aria-label={interpolate(t.editLabel, { title: link.title })}
                    onClick={() => onEdit(link)}
                  >
                    {t.edit}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

export function QuickLinksPage() {
  const { resource, reload } = useReloadable(() => loadQuickLinks)
  const [editing, setEditing] = useState<QuickLink | 'new' | null>(null)
  const link = editing === 'new' ? null : editing
  return (
    <>
      <PageHeader title={settings.title} />
      <SettingsTabs />
      <div className="e-body">
        <ResourceView resource={resource} loading={t.loading} shape="groups" heading error={t.failure}>
          {(links) => <LinksView links={links} onAdd={() => setEditing('new')} onEdit={setEditing} />}
        </ResourceView>
      </div>
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={link ? form.editTitle : form.addTitle}
        className="ql-dialog"
      >
        {editing === null ? null : (
          <LinkForm
            link={link}
            save={async (input) => {
              await saveQuickLink(input, link?.id)
              reload()
            }}
            remove={async () => {
              if (link) await removeQuickLink(link.id)
              reload()
            }}
            onClose={() => setEditing(null)}
          />
        )}
      </Dialog>
    </>
  )
}
