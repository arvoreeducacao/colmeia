import type { Work } from './work-api.js'

const hoursAgo = (now: Date, hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000).toISOString()

export function exampleWork(now: Date): Work {
  return {
    since: hoursAgo(now, 36),
    items: [
      {
        area: 'climate',
        agent: 'pulse',
        action: 'read_reply',
        count: 9,
        lastAt: hoursAgo(now, 1),
        subjectRef: 'pulse_survey:example',
      },
      {
        area: 'openings',
        agent: 'recruiting',
        action: 'screening',
        count: 14,
        lastAt: hoursAgo(now, 2),
        subjectRef: null,
      },
      {
        area: 'enter_and_leave',
        agent: 'admission',
        action: 'check_document',
        count: 6,
        lastAt: hoursAgo(now, 20),
        subjectRef: null,
      },
      {
        area: 'probation',
        agent: 'probation',
        action: 'read_checkpoint',
        count: 1,
        lastAt: hoursAgo(now, 26),
        subjectRef: null,
      },
    ],
  }
}
