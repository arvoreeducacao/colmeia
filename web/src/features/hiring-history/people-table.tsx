import { MagnifyingGlass } from '@phosphor-icons/react'
import { interpolate } from '../../i18n/format.js'
import { Pager } from '../../ui/data-table.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ListLink } from '../../ui/list-link.js'
import type { HistoryPeople, HistoryPerson } from './api.js'
import { formatMonth } from './format.js'
import { messages } from './messages.js'
import { personPath, Result, useCanReadResumes } from './parts.js'

const c = messages.columns

function OpenFile({ person, across }: { person: HistoryPerson; across: boolean }) {
  const action = person.hasResume ? messages.file.open : messages.file.openApplications
  return (
    <ListLink
      className="e-btn e-btn-tertiary e-btn-sm"
      to={personPath(person.applicationId, across ? null : person.jobId)}
      aria-label={interpolate(messages.file.openFor, { action, name: person.name ?? messages.file.noName })}
    >
      {action}
    </ListLink>
  )
}

export function PeopleTable({
  data,
  across = false,
  empty,
  onPage,
}: {
  data: HistoryPeople
  across?: boolean
  empty: { title: string; text: string }
  onPage: (page: number) => void
}) {
  const canOpen = useCanReadResumes()
  if (!data.people.length) return <EmptyState icon={MagnifyingGlass} title={empty.title} text={empty.text} />
  return (
    <>
      <table className={across ? 'e-tbl e-data hh-people is-across' : 'e-tbl e-data hh-people'}>
        <thead>
          <tr>
            <th scope="col">{c.person}</th>
            {across ? (
              <>
                <th scope="col">{c.lastJob}</th>
                <th scope="col">{c.when}</th>
              </>
            ) : (
              <th scope="col">{c.step}</th>
            )}
            <th scope="col">{c.result}</th>
            {canOpen ? (
              <th scope="col">
                <span className="e-visually-hidden">{c.file}</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {data.people.map((person) => (
            <tr key={person.applicationId}>
              <td className="hh-who">
                <b>{person.name ?? messages.file.noName}</b>
                {across && person.email ? <p className="e-muted">{person.email}</p> : null}
              </td>
              {across ? (
                <>
                  <td data-label={c.lastJob}>{person.jobName}</td>
                  <td data-label={c.when} className="hh-when">
                    {formatMonth(person.appliedAt)}
                  </td>
                </>
              ) : (
                <td data-label={c.step}>{person.step}</td>
              )}
              <td data-label={c.result}>
                <Result person={person} />
              </td>
              {canOpen ? (
                <td className="hh-action">
                  <OpenFile person={person} across={across} />
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
      {data.total > data.pageSize ? (
        <Pager
          pageIndex={data.page - 1}
          pageSize={data.pageSize}
          total={data.total}
          onPrevious={() => onPage(data.page - 1)}
          onNext={() => onPage(data.page + 1)}
        />
      ) : null}
    </>
  )
}
