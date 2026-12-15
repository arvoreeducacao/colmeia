# Contract between modules

This is what one module can expect from another. Change it only through a pull request approved by the architecture owner (see `AGENTS.md`).

## Core entities

All ids are UUID strings. Dates are ISO 8601 strings in UTC; calendar dates (`YYYY-MM-DD`) have no time.

| Entity | Fields | Notes |
|---|---|---|
| `Person` | `id`, `name`, `preferredName`, `workEmail`, `positionId`, `teamId`, `leaderId`, `status`, `startDate`, `endDate` | `status`: `candidate_hired`, `onboarding`, `active`, `on_leave`, `offboarded`. All fields are tier `general`. |
| `Team` | `id`, `name`, `parentId`, `leadId` | A tree. `leadId` is a `Person`. |
| `Position` | `id`, `title`, `level`, `track` | `track`: `individual` or `leadership`. |
| `PersonField` | `personId`, `field`, `tier`, `value` | Every field above `general`. Encrypted at rest. Read only through `readField`. |
| `TimelineEvent` | `id`, `personId`, `type`, `occurredAt`, `source`, `tier`, `summary`, `ref` | Append only. `summary` is short text in Portuguese for the screen; `ref` points to the module record. |
| `Viewer` | `personId`, `roles` | `roles`: `employee`, `people_team`, `payroll`, `listening_recipient`, `admin`. Leadership is not a role: it comes from the reporting line. |

## What core offers

| Function | Who uses it | Returns |
|---|---|---|
| `getPerson(id)` | everyone | `Person` or `undefined` |
| `listPeople(filter)` | everyone | `Person[]` |
| `directReports(personId)` | everyone | `Person[]` |
| `chainAbove(personId)` | everyone | leaders from the closest up |
| `isLeaderOf(leaderId, personId)` | everyone | true when `leaderId` is anywhere above `personId` |
| `canRead(viewer, subjectId, tier, org)` | everyone | the access decision, pure |
| `readField(viewer, personId, field, purpose)` | everyone | the value, after `canRead` and the read audit |
| `appendEvent(event)` | modules that create history | the stored `TimelineEvent` |
| `listEvents(viewer, personId)` | `profile` and agents | the events the viewer can read |

## Timeline event types

Modules write history only through `appendEvent`. The profile shows it. A new type is a contract change.

| Type | Written by | Tier |
|---|---|---|
| `hired` | recruiting | `general` |
| `admission_completed` | admission | `general` |
| `position_changed` | core | `general` |
| `team_changed` | core | `general` |
| `leader_changed` | core | `general` |
| `salary_changed` | core | `pay` |
| `time_off_approved` | time | `general` |
| `leave_started`, `leave_ended` | time | `health` |
| `feedback_given` | conversations | `development` |
| `one_on_one_held` | conversations | `development` |
| `development_alert` | conversations | `development` |
| `review_signed` | reviews | `development` |
| `track_completed` | learning | `general` |
| `access_granted`, `access_revoked` | access | `general` |
| `offboarded` | core | `general` |

## Events between modules

Core emits these in process. Listeners must be idempotent.

- `person.created`, `person.updated`, `person.offboarded`
- `team.updated`
- `timeline.appended`
