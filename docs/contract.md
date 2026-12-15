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

All functions live on `CoreStore` (`src/core/store.ts`); the pure helpers in `src/core/org.ts`, `src/core/policy.ts` and `src/core/timeline.ts` work without a database.

| Function | Who uses it | Returns |
|---|---|---|
| `getPerson(id)` | everyone | `Person` or `undefined` |
| `listPeople(filter)` | everyone | `Person[]` |
| `directReports(personId)` | everyone | `Person[]` |
| `chainAbove(personId)` | everyone | leaders from the closest up |
| `isLeaderOf(leaderId, personId)` | everyone | true when `leaderId` is anywhere above `personId` |
| `canRead(viewer, subjectId, tier, org)` | everyone | the access decision, pure |
| `readField(viewer, personId, field, purpose)` | everyone | the value, after `canRead` and the read audit |
| `upsertPerson(person)`, `upsertTeam(team)`, `upsertPosition(position)` | importers and flows that change people | the stored entity; emits `person.*` and `team.updated` |
| `appendEvent(event)` | modules that create history | the stored `TimelineEvent`; the same `id` twice is stored once |
| `listEvents(viewer, personId)` | `profile` and agents | the events the viewer can read |

## Signed-in viewer

Every route under `/api` runs behind `requireViewer` (`src/auth/middleware.ts`) and reads the `Viewer` with `c.get('viewer')`. Anyone with a verified email in the company domains can sign in. The first sign-in registers the person as `active`, without team or leader, until the people base is imported; an offboarded person cannot sign in. Roles come from `person_roles`, and `ROLE_GRANTS` adds roles to listed emails at sign-in. `GET /api/me` returns the person and the roles.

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

## What recruiting offers

- `createRecruitingOpeningsSource(store, core)` (`src/recruiting/openings-source.ts`) implements the `PublishedOpeningsSource` port of `src/careers`. It lists only openings the people team approved and that are still open.
- `/api/recruiting/*` runs behind `requireViewer` and serves the funnel screens: openings, the opening request and its approval, applications, stage moves, rejections with feedback, messages and interviews. The reads answer in the shapes of the typed client in `web/src/features/recruiting/api/schemas.ts`, and a test in `src/recruiting` parses every answer with those schemas.
- `/public/recruiting/openings/:slug/assessment` and `POST /public/recruiting/openings/:slug/applications` take applications without sign-in.
- The tables `recruiting_*`, `flow_*` and `agent_actions` belong to recruiting, flows and agents. Other modules use the routes above, never the tables.
- `recruiting_mailboxes` keeps, per person of the people team who connected Gmail, the refresh token encrypted with `RECRUITING_TOKEN_KEY` (AES-256-GCM). Only the recruiting module decrypts it, the API never returns it, and the person can disconnect, which deletes the row.
- `/hooks/whatsapp` is the only public path besides `/public`; it accepts only Meta webhooks signed with the app secret.
- Candidate contact data, resumes and assessment answers are personal data. Until field encryption (#2) lands they stay in recruiting tables and leave the module only through the routes above, to the people team and the leaders of the opening.
