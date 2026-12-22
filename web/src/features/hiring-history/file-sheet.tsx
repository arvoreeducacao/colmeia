import { LinkedinLogo } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { useResource } from '../../api/use-resource.js'
import { ResourceView } from '../../ui/resource-view.js'
import { Sheet } from '../../ui/sheet.js'
import { type HistoryFile, loadFile, type Resume } from './api.js'
import { educationLine, experiencePeriod, formatMonth, resultLabel, withKeys } from './format.js'
import { messages } from './messages.js'

const text = messages.file

const joined = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ')

function ResumeSections({ resume }: { resume: Resume }) {
  return (
    <>
      {resume.linkedinUrl ? (
        <a className="hh-linkedin" href={resume.linkedinUrl} target="_blank" rel="noreferrer">
          <LinkedinLogo aria-hidden="true" />
          {text.linkedin}
        </a>
      ) : null}
      {resume.experience.length ? (
        <section>
          <h3>{text.experience}</h3>
          <ol className="hh-jobs">
            {withKeys(resume.experience, (job) => `${job.role}-${job.company}-${job.start}`).map(
              ({ key, item: job }) => (
                <li key={key} className={job.end ? undefined : 'is-current'}>
                  <b>{job.role ?? job.company}</b>
                  <p className="e-muted">{joined(job.role ? job.company : null, experiencePeriod(job))}</p>
                  {job.activities ? <p className="hh-activities">{job.activities}</p> : null}
                </li>
              ),
            )}
          </ol>
        </section>
      ) : null}
      {resume.education.length ? (
        <section>
          <h3>{text.education}</h3>
          <ul className="hh-facts">
            {withKeys(resume.education, (entry) => `${entry.course}-${entry.institution}`).map(
              ({ key, item: entry }) => (
                <li key={key}>
                  <span>{entry.course ?? entry.institution}</span>
                  <p className="e-muted">
                    {joined(entry.course ? entry.institution : null, educationLine(entry))}
                  </p>
                </li>
              ),
            )}
          </ul>
        </section>
      ) : null}
      {resume.languages.length ? (
        <section>
          <h3>{text.languages}</h3>
          <ul className="hh-facts is-pairs">
            {withKeys(resume.languages, (entry) => entry.language).map(({ key, item: entry }) => (
              <li key={key}>
                <span>{messages.languages[entry.language] ?? entry.language}</span>
                {entry.level ? (
                  <span className="e-muted">{messages.languageLevels[entry.level] ?? entry.level}</span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  )
}

export function FileBody({ file }: { file: HistoryFile }) {
  return (
    <div className="hh-file">
      {file.resume ? <ResumeSections resume={file.resume} /> : null}
      {file.missing ? <p className="hh-missing">{text.missing[file.missing]}</p> : null}
      <section>
        <h3>{text.applications}</h3>
        <ul className="hh-facts">
          {file.applications.map((application) => (
            <li key={application.applicationId}>
              <span>{application.jobName}</span>
              <p className="e-muted">
                {joined(
                  application.status === 'hired' ? null : application.step,
                  resultLabel(application),
                  formatMonth(application.appliedAt),
                )}
              </p>
              {application.notes ? <p className="hh-notes">{application.notes}</p> : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function FileContent({ applicationId }: { applicationId: number }) {
  const load = useMemo(() => loadFile(applicationId), [applicationId])
  const resource = useResource(load)
  return (
    <ResourceView resource={resource} loading={text.loading} shape="detail" error={text.error}>
      {(file) => <FileBody file={file} />}
    </ResourceView>
  )
}

export type OpenedPerson = { applicationId: number; name: string | null; email: string | null }

export function FileSheet({ person, onClose }: { person: OpenedPerson | null; onClose: () => void }) {
  if (!person) return null
  return (
    <Sheet
      open
      className="hh-sheet"
      title={person.name ?? text.noName}
      description={person.email ?? undefined}
      onClose={onClose}
    >
      <FileContent key={person.applicationId} applicationId={person.applicationId} />
    </Sheet>
  )
}
