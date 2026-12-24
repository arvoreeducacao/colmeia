import { LinkedinLogo } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { useListSearch } from '../../ui/list-link.js'
import { ModelHead } from '../../ui/model-head.js'
import { Skeleton } from '../../ui/skeleton.js'
import { type HistoryFile, loadFile, type Resume } from './api.js'
import { educationLine, experiencePeriod, formatMonth, resultLabel, withKeys } from './format.js'
import { messages } from './messages.js'
import { type Crumb, HistoryFailure, HistoryHeader, historyPath } from './parts.js'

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
    <div className="hh-person">
      <div className="hh-file">
        {file.resume ? <ResumeSections resume={file.resume} /> : null}
        {file.missing ? <p className="hh-missing">{text.missing[file.missing]}</p> : null}
      </div>
      <aside className="hh-file">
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
      </aside>
    </div>
  )
}

export function HistoryPersonPage() {
  const { jobId, applicationId = '' } = useParams()
  const load = useMemo(() => loadFile(applicationId), [applicationId])
  const resource = useResource(load)
  const search = useListSearch(jobId ? '' : '?tab=people')
  const file = resource.status === 'ready' ? resource.data : null
  const name = file ? (file.name ?? text.noName) : text.page
  const job = file?.applications.find((application) => String(application.jobId) === jobId)
  const trail: Crumb[] = [
    ...(jobId ? [{ label: job?.jobName ?? text.job, to: `${historyPath}/${jobId}${search}` }] : []),
    { label: name },
  ]
  return (
    <>
      <HistoryHeader trail={trail} backTo={jobId ? historyPath : `${historyPath}${search}`} />
      <div className="e-body">
        {resource.status === 'error' ? (
          <HistoryFailure error={resource.error} retry={resource.retry} text={text} />
        ) : file ? (
          <>
            <ModelHead eyebrow={messages.title} title={name} summary={file.email ?? undefined} />
            <FileBody file={file} />
          </>
        ) : (
          <Skeleton shape="detail" heading label={text.loading} />
        )}
      </div>
    </>
  )
}
