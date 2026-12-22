import { type ReactNode, useCallback } from 'react'
import type { Personal } from '../../../../src/profile/personal.js'
import { useResource } from '../../api/use-resource.js'
import { formatCalendarDate } from '../../i18n/format.js'
import type { Session } from '../../session/session.js'
import { HelpTip } from '../../ui/help-tip.js'
import { DeclarationSection } from './declaration-section.js'
import { EducationSection } from './education-section.js'
import { formatPhone } from './format.js'
import { Part } from './leader-view.js'
import { messages as peopleMessages } from './messages.js'
import { loadPersonal } from './records-api.js'
import { messages } from './records-messages.js'

const text = peopleMessages.person

type Field = Personal['fields'][number]

export function fieldValue(field: Field): string | null {
  if (field.value && field.field === 'birth_date') return formatCalendarDate(field.value, 'long')
  if (field.value && field.field === 'phone') return formatPhone(field.value)
  return field.value
}

export function ContactFacts({ fields }: { fields: readonly Field[] }) {
  return (
    <dl className="pp-facts">
      {fields.map((field) => (
        <div key={field.field} className="pp-fact">
          <dt>{text.fields[field.field]}</dt>
          <dd>{fieldValue(field) ?? <span className="e-muted">{text.notInformed}</span>}</dd>
        </div>
      ))}
    </dl>
  )
}

export function PersonalTab({
  personId,
  session,
  self,
}: {
  personId: string
  session: Session
  self: boolean
}): ReactNode {
  const load = useCallback(
    (signal: AbortSignal) => loadPersonal(personId, session)(signal),
    [personId, session],
  )
  const resource = useResource(load, { live: true })
  return (
    <>
      <Part
        id="contact"
        copy={messages.contact}
        help={<HelpTip label={text.whoSees} text={text.tiers.personal.whoSees} />}
        resource={resource}
        shape="list"
        rows={3}
      >
        {(data) => <ContactFacts fields={data.fields} />}
      </Part>
      {resource.status === 'ready' ? (
        <EducationSection
          personId={personId}
          session={session}
          entries={resource.data.education}
          canEdit={resource.data.canEditEducation}
        />
      ) : null}
      {self ? <DeclarationSection personId={personId} session={session} /> : null}
    </>
  )
}
