import { EventEmitter } from 'node:events'
import type { Person, Team, TimelineEvent } from './types.js'

type CoreEvents = {
  'person.created': [Person]
  'person.updated': [Person]
  'person.offboarded': [Person]
  'team.updated': [Team]
  'timeline.appended': [TimelineEvent]
}

export class CoreEventBus extends EventEmitter<CoreEvents> {}
