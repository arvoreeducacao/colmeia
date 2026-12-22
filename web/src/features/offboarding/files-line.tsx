import { Folder } from '@phosphor-icons/react'
import { addDays } from '../../../../src/flows/model.js'
import { DAYS_UNTIL_DELETION, filesAreSettled } from '../../../../src/offboarding/model.js'
import { formatCalendarDate, interpolate, plural } from '../../i18n/format.js'
import { Button, ButtonLink } from '../../ui/button.js'
import { clock, localDate } from '../admission/view.js'
import { markFilesSaved } from './api.js'
import type { LeftFiles } from './cutoff.js'
import { Problem, useAction } from './mail-route.js'
import { messages } from './messages.js'

const text = messages.files.line

export function LeaverFilesLine({
  requestId,
  name,
  left,
  leader,
  peopleTeam,
  onChanged,
}: {
  requestId: string
  name: string
  left: LeftFiles
  leader: string
  peopleTeam: boolean
  onChanged: () => void
}) {
  const { files, lastDay } = left
  const { busy, problem, run } = useAction(onChanged)
  const list = `/offboardings/${requestId}/files`
  const count = files.kept.length
  const chosen = files.chosenAt
  const settled = filesAreSettled(files)
  const byHand = peopleTeam && chosen !== null && !settled
  const asks = !peopleTeam && !chosen
  const title = !chosen
    ? peopleTeam
      ? interpolate(text.unanswered, { leader, name })
      : interpolate(plural(files.count, text.used), { name })
    : files.savedAt
      ? plural(count, messages.files.kept)
      : interpolate(plural(count, byHand ? text.byHand : text.stays), { name })
  const note = asks
    ? files.count === 0
      ? text.confirmNone
      : interpolate(text.deleted, {
          date: formatCalendarDate(addDays(lastDay, DAYS_UNTIL_DELETION)),
        })
    : !chosen || byHand
      ? null
      : settled || peopleTeam
        ? interpolate(messages.files.chosenBy, {
            name: files.chosenByName ?? leader,
            date: formatCalendarDate(localDate(chosen)),
            time: clock(chosen),
          })
        : text.beingSaved
  return (
    <div className="of-cuts">
      <div className="of-cut is-open of-mail">
        <Folder aria-hidden="true" />
        <div>
          <b>{title}</b>
          {note ? <p>{note}</p> : null}
          {asks ? (
            <div className="of-actions">
              <ButtonLink size="sm" variant="primary" to={list}>
                {text.choose}
              </ButtonLink>
            </div>
          ) : null}
          {byHand ? (
            <>
              <ol className="of-mail-how">
                {text.steps.map((line) => (
                  <li key={line}>{interpolate(line, { name, by: files.chosenByName ?? leader })}</li>
                ))}
              </ol>
              <div className="of-actions">
                <ButtonLink size="sm" to={list}>
                  {text.openList}
                </ButtonLink>
                {files.folder ? (
                  <a
                    className="e-btn e-btn-default e-btn-sm"
                    href={files.folder}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {messages.files.openFolder}
                  </a>
                ) : null}
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={busy !== null}
                  onClick={() => void run('saved', () => markFilesSaved(requestId))}
                >
                  {busy ? messages.severance.working : text.done}
                </Button>
              </div>
            </>
          ) : null}
          <Problem>{problem}</Problem>
        </div>
        {asks || byHand || files.savedAt ? null : (
          <ButtonLink size="sm" variant="quiet" to={list}>
            {chosen ? text.change : text.pick}
          </ButtonLink>
        )}
      </div>
    </div>
  )
}
