# Contract between modules

This is what one module can expect from another. Change it only through a pull request approved by the architecture owner (see `AGENTS.md`).

## Core entities

All ids are UUID strings. Dates are ISO 8601 strings in UTC; calendar dates (`YYYY-MM-DD`) have no time.

| Entity | Fields | Notes |
|---|---|---|
| `Person` | `id`, `name`, `preferredName`, `workEmail`, `positionId`, `teamId`, `leaderId`, `status`, `startDate`, `endDate` | `status`: `candidate_hired`, `onboarding`, `active`, `on_leave`, `offboarded`. All fields are tier `general`. |
| `Team` | `id`, `name`, `parentId`, `leadId` | A tree. `leadId` is a `Person`. |
| `Position` | `id`, `title`, `level`, `track` | `track`: `individual` or `leadership`. |
| `PersonField` | `personId`, `field`, `tier`, `value` | Every field above `general`. Encrypted at rest. Read only through `readField`. The fields and their tiers are listed in `src/core/fields.ts`; a new field is a contract change. A field family holds many fields under one tier, named `<family>:<key>`: `document:<key>` (`personal`) and `health_document:<key>` (`health`) keep the files a person sends. `exit_type` and `exit_reason` (`personal`) keep why a person left; the `offboarded` event only says when. |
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
| `listTeams()`, `listPositions()` | everyone | `Team[]`, `Position[]` |
| `readField(viewer, personId, field, purpose)` | everyone | the value or `null`, after `canRead` and the read audit; throws `FieldReadDenied` (and records the denied attempt) or `UnknownField` |
| `writeField(personId, field, value)` | importers and flows that change people | seals the value with the key of the field tier; `null` removes the field |
| `upsertPerson(person)`, `upsertTeam(team)`, `upsertPosition(position)` | importers and flows that change people | the stored entity; emits `person.*` and `team.updated` |
| `appendEvent(event)` | modules that create history | the stored `TimelineEvent`; the same `id` twice is stored once |
| `listEvents(viewer, personId)` | `profile` and agents | the events the viewer can read |

## Field encryption and the read audit

`src/security` seals every value above `general` before it reaches the database and records every read.

- Envelope encryption: each value is sealed with AES-256-GCM under a data key, and the data key is wrapped by the key of the tier in the key management service. The sealed value carries the wrapped data key and is bound to its subject, field and tier, so it cannot be moved to another row.
- `FieldVault.seal(ref, value)` seals; `FieldVault.read(reader, items)` decrypts and writes one `read_audit` row per subject and field it decrypted; `FieldVault.denied(reader, ref)` records a refused read. Empty values are not decrypted and not recorded.
- A reader is a person (`{ personId, purpose }`) or an agent (`{ agent, purpose }`). The purpose names the screen or the agent call, for example `person_page`, `application_record` or `screening`.
- `read_audit` keeps `viewer_id` or `agent`, `subject_kind` (`person` or `candidate`), `subject_id`, `field`, `tier`, `purpose`, `allowed` and `read_at`.
- Lookups by a sealed value use a blind index (`FieldVault.index(field, value)`), an HMAC whose key is itself sealed in `security_keys`.
- Modules never decrypt on their own: person fields go through `readField`, and a module that stores a sealed value of its own reads it only through `FieldVault.read`.
- The time module keeps leaves (tier `health`) and punches only in memory today. When it stores them, it seals them through `FieldVault` and reads them with a reader.

## Signed-in viewer

Every route under `/api` runs behind `requireViewer` (`src/auth/middleware.ts`) and reads the `Viewer` with `c.get('viewer')`. The viewer comes from the session cookie, or from an MCP call that runs the route in process for the signed-in person (`onBehalfOf`), so a route answers an assistant exactly as it answers the web. Anyone with a verified email in the company domains can sign in. The first sign-in registers the person as `active`, without team or leader, until the people base is imported; an offboarded person cannot sign in. Roles come from `person_roles`, and `ROLE_GRANTS` adds roles to listed emails at sign-in. `GET /api/me` returns the person and the roles. `/api/profile/*` serves the profile module with `CoreStore` as its source, so the person page reads fields through `readField`.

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

## What flows offers

Every request to the people team (an opening, an admission, a promotion, time off, an offboarding) runs as a flow request on a flow template the people team configures.

- A template has a `kind` (`hiring`, `admission`, `position_change`, `time_off`, `offboarding`) and a name, and keeps every version of its definition. The people team edits a draft and publishes it; a request keeps the version it started on. The definition says what starts it, the date the steps count from (`request` or `start_date`), who approves the plan, the board of the card, the texts the agent reads, and the steps.
- A step has a `day` from the anchor date (`until` true means "by that day", otherwise "on that day"), an `owner` (`agent`, `people_team`, `leader`, `payroll`, `person`), the `action` the agent runs, what the agent prepares, an optional `approval` (`people_team`, `leader`, `payroll`), the documents it collects and the meetings it books. An action is valid only if the agent of the kind registered it.
- The agent writes the plan: it picks the template, explains what it skips and asks what is missing. A step with an approval point or owned by a person is never skipped by the agent. A step starts on its day once every earlier step has started and every earlier approval point is approved. The agent stops at each approval point; a rejection or a correction is stored with its reason as a lesson and is read by the agent the next time it plans or runs that step.
- Each request mirrors to a card on the company request board when the board is configured. The card carries the title, the plan and the progress, never a value above `general`.
- `FlowEngine` (`src/flows/engine.ts`) is how a module runs a kind: `registerAgent(kind, actions)` declares what the agent of the kind can run, `start(input)` opens a request (the same open `kind` and `subjectRef` returns the existing one), `wake(requestId, stepKey)` resumes a step that waits for something outside, `findOpen(kind, subjectRef)` reads the open request of a subject, `patchStep(requestId, stepKey, change)` updates the note and output of a step in the same queue as the engine, for a module that receives something for a waiting step, and `requestOf(id)`, `stepsOf(id)` and `openOfPerson(kind, personId)` read requests and steps for the module of the kind.
- `/api/flows/*` runs behind `requireViewer`. `GET /templates`, `POST /templates`, `GET /templates/:id`, `PUT /templates/:id/draft`, `POST /templates/:id/publish`, `POST /templates/:id/test` (plans the draft on the latest requests of its kind without saving), `POST /templates/:id/suggestions` and `POST /templates/:id/suggestions/dismiss` (changes the agent proposes from the corrections since the last publish), and `DELETE /templates/:id` are for `people_team` and `admin`. `GET /requests`, `POST /requests`, `GET /requests/:id`, `POST /requests/:id/plan/approve`, `POST /requests/:id/plan/reject`, `POST /requests/:id/steps/:key/approve`, `/reject`, `/complete`, `/skip`, `/retry` and `POST /requests/:id/cancel` check who may act on each step: the people team on every step, the leader and the leaders above on `leader` steps, `payroll` on `payroll` steps, the person on `person` steps.
- The tables `flow_templates`, `flow_template_versions`, `flow_requests`, `flow_steps`, `flow_approvals` and `flow_lessons` belong to flows. A step output keeps only `general` values; sealed values stay in person fields and are pointed to by field name.

## What recruiting offers

- `createRecruitingOpeningsSource(store, core)` (`src/recruiting/openings-source.ts`) implements the `PublishedOpeningsSource` port of `src/careers`. It lists only openings the people team approved and that are still open.
- `/api/recruiting/*` runs behind `requireViewer` and serves the funnel screens: openings, the opening request and its approval, applications, stage moves, rejections with feedback, messages and interviews. The reads answer in the shapes of the typed client in `web/src/features/recruiting/api/schemas.ts`, and a test in `src/recruiting` parses every answer with those schemas.
- `/public/recruiting/openings/:slug/assessment` and `POST /public/recruiting/openings/:slug/applications` take applications without sign-in.
- The tables `recruiting_*`, `flow_*` and `agent_actions` belong to recruiting, flows and agents. Other modules use the routes above, never the tables.
- `recruiting_mailboxes` keeps, per person of the people team who connected Gmail, the refresh token encrypted with `RECRUITING_TOKEN_KEY` (AES-256-GCM). Only the recruiting module decrypts it, the API never returns it, and the person can disconnect, which deletes the row.
- A stage of an opening may be a trial (`trial: 'sales_call' | 'coding'`). Recruiting runs both trials itself. `recruiting_trials` keeps one row per application and trial stage: the status (`invited`, `done`, `failed`, `expired`), whether the link reached the candidate, when the candidate accepted the recording, the plan of the trial (which call scenarios and exercise it uses), the 0 to 10 score and the graded result (summary, criteria and checks). The funnel shows it on the application.
- The simulated sales call: `recruiting_call_scenarios` holds the synthetic customers (an invented school and person, how they behave, their objections, what makes them accept, the briefing the candidate reads, the goal and the scorecard). They are tier `general` and never hold a real person. `recruiting_trial_calls` holds each call of a candidate: the voice provider conversation id, when the persona spoke first and last, the transcript (tier `personal`, sealed), the grading (scorecard answers, summary and goal check), the score and the duration.
- The correct-the-AI exercise: `recruiting_call_exercises` holds an AI instruction section with a known flaw, its frozen context and synthetic cases (target cases the fix must solve and control cases it must keep). `recruiting_trial_exercise_tests` holds each test a candidate runs: the edited section (tier `personal`, sealed), the lines changed, the case results and the score; one test may be delivered.
- The coding interview: `recruiting_coding_challenges` holds a problem (the brief the candidate reads, the starter files, an optional setup command, the hidden test files and named checks, the grading rubric, the model the candidate's agent uses, the time limit and the AI budget). It is tier `general`. `recruiting_coding_sessions` holds each attempt of a candidate: the isolated task that runs it and the sealed task that runs the hidden checks, the hash of the candidate's short-lived AI key, the budget and what was spent, the deadline, the final diff (tier `personal`, sealed), the hidden check results, the AI evaluation and the 0 to 10 score. At most one attempt per trial is open at a time. `recruiting_coding_ai_calls` logs each call the candidate's agent makes: the model, the last prompt and the answer (tier `personal`, sealed), the tools it used, the tokens and the cost.
- `onHired(listener)` tells other modules that the people team marked an application as hired, and `hires` implements the `RecruitingHires` port of admission. The e-mail and phone of the candidate leave recruiting only there, read with the agent reader `admission`.
- `recruiting_settings` keeps recruiting configuration that the service manages itself, such as the id and config hash of the voice agent it created at the provider. It never holds a secret.
- The candidate takes a trial without signing in, at `/public/recruiting/trials/:token`; the trial keeps only the hash of that token, in `external_id`. The page works only while the trial is invited and not expired. The voice provider reaches `/hooks/recruiting/voice/*`: the persona turns with a service key, and the end of call notice signed by the provider.
- How an opening runs (`/openings/:id/setup`): the people team and the leader of the opening change the pass mark of a scored stage as a draft (`POST .../setup/stages/:stageId/pass-rule`), replay the last applications against the draft (`POST .../setup/test`) and publish it (`POST .../setup/publish`). A stage that is not in the opening answers 404, a rule that is not one of the stage options 422, and a test or publish with no draft 409. The draft lives in `recruiting_openings.setup_draft` until it is published into `stages`.
- `GET /api/recruiting/assessments` lists the assessment of each open opening the viewer can follow. Before the list shows one, the agent writes a reference answer and a weak answer and grades both with the screening grader; `recruiting_openings.assessment_check` keeps the name, both scores and a hash of the case, so the check runs again only when the case changes.
- The people team takes over the conversation of an application (`POST /applications/:id/takeover`), writes to the candidate in the same thread (`POST /applications/:id/messages`) and hands it back (`POST /applications/:id/handback`). While `recruiting_applications.taken_over_by` is set the agent does not write to that candidate. `recruiting_messages.sent_by` names the person who wrote an outbound message; empty means the agent. A message the owner of the opening mailbox writes by hand in the candidate's Gmail thread is read as theirs and takes the conversation over too. On WhatsApp a person writes only after the candidate wrote in the last 24 hours; before that the route answers 409.
- `recruiting_guidance` keeps the inclusion guidance the people team writes for the company (`scope = 'company'`) and per opening (`scope = 'opening:<id>'`). Screening reads both as context; it is company text, tier `general`.
- `flow_slack_threads` links a request made in Slack (`subject_ref`, for example `opening:<id>`) to its thread, so the agent answers and reports there. It belongs to flows.
- `/hooks/whatsapp` and `/hooks/careers/reviews/inbound` are the only public paths besides `/public`. The first accepts only Meta webhooks signed with the app secret; the second only a bearer token (see careers).
- Candidate e-mail, phone, resume, assessment answer and the messages with the candidate are tier `personal` and sealed at rest. The candidate name and city stay `general`, like the name of an employee. Candidates are found by the blind index of the e-mail and of the last eight digits of the phone.
- `RecruitingStore` decrypts these values only in `readCandidateContact`, `readApplicationContent`, `listMessages` and `activeApplicationIdsByContact`, each with a reader; `Application` and `Candidate` carry no sealed value. They leave the module only through the routes above, to the people team and the leaders of the opening.

## What admission offers

- An admission is a flow request of kind `admission`. It starts when the people team marks an application as hired: recruiting calls `onHired` listeners with the application id, and admission opens the request with the subject `application:<id>`.
- The agent proposes the record of the new person (name, team, leader, position, work e-mail, start date) from the opening and the candidate, and stops for the people team. `PUT /api/admission/:requestId/record` corrects the proposal before the approval. The approval creates the `Person` with status `candidate_hired`, which opens the access tasks of the position package in the access module, and copies the candidate e-mail and phone to the person fields `personal_email` and `phone`.
- The agent asks the new person for the documents of the template by e-mail, with a link to `/public/admission/<link>`, where the person sends each file without signing in. The link is an HMAC of the request, works only while the request is open, and changes when the people team asks for a new one. The agent checks each file as it arrives (readable, the right document, the right name) and seals the accepted file in the person field `document:<key>` or `health_document:<key>`, and the numbers it reads in `cpf`, `national_id` and `pis`. A file the check refuses is not stored. The step output keeps only the state of each document and the reason in Portuguese.
- `GET /api/admission/:requestId/documents` lists the state of each document, and `GET /api/admission/:requestId/documents/:key` returns the file through `readField`, so the read policy and the read audit apply (the people team reads `document:*`; only the person and payroll read `health_document:*`). `POST /api/admission/:requestId/link` makes a new link. These routes are for `people_team` and `admin`.
- The agent books the first-week meetings of the template in the calendar of the people team host and of the leader, moving a meeting to the next free half hour when the host is busy, and sends the new person a welcome message with the first day. On the start date it sets the person to `onboarding` and writes `admission_completed`.
- Admission reads recruiting only through `RecruitingHires` (`hire(applicationId)` and `message(applicationId, { subject, body })`, which also stores the message in the application thread), and the access state of the person only through the `access_granted` events of the timeline until access offers a call for it.

## What conversations offers

- A recorded meeting or a chat between two people reaches Colmeia at `POST /hooks/conversations` with the bearer token `CONVERSATIONS_INBOUND_TOKEN`. The body has `source` and `externalId` (the same pair again updates the conversation), `channel` (`meeting` or `chat`), `startedAt`, `minutes`, the work e-mails in `participants`, an optional `link` to the original at the recorder, an optional `kind` hint, and either `findings` (rubric criteria met with the second and a short note, feedbacks with the e-mails of both people, a short quote, the feedback criteria and a better wording, agreements, and the seconds of severe conduct) or `transcript`. A transcript is read by the agent with the rubric and dropped: it is never stored nor logged. Fewer than two known people answers 202 `ignored`; findings and a transcript together answer 400. `GET /hooks/conversations/rubric` gives the recorder the rubric in effect, or 404 `no_rubric`.
- Colmeia decides the kind from the org, not from the recorder: two people where one is the direct leader of the other is a `one_on_one`; a meeting the recorder or the agent calls a results meeting, with a leader and their people, is a `results_meeting`; any other meeting or chat is `other` and counts only as contact. A one-on-one writes `one_on_one_held` on the timeline of the person led, and each feedback writes `feedback_given` on the timeline of who received it, both tier `development`.
- The leadership rubric has `one_on_one`, `results_meeting` and `feedback` criteria, each with a weight (the weights of a part add up to 100), and a minimum: a one-on-one every N days and nobody without a conversation for more than N days. It keeps every version. The people team and admin edit a draft (`PUT /api/conversations/rubric/draft`), ask the agent to draft it from their material (`POST /api/conversations/rubric/draft/ai`) and publish it (`POST /api/conversations/rubric/publish`), which takes effect the next day. A starter rubric is seeded as a draft and scores nothing until the people team publishes it; until then the period without conversation is 30 days (decision 17). `GET /api/conversations/rubric` (current, draft and versions) is for everyone signed in.
- The score of a meeting goes from 0 to 10: the weights of the criteria met over the weights of the criteria checked, under the rubric version in effect on the meeting day.
- Who reads what (decision 18): the content of a conversation (criteria per meeting, notes, agreements, feedback quotes) is read only by the people in it, through `canReadConversation` in `src/core/policy.ts`. The aggregates of a leader (who they talked with and when, scores, how often each criterion was met, feedback counts, alerts) follow `canRead(viewer, leaderId, 'development')`: the people team, the leader and the leaders above. Admin reads neither. Every sealed value goes through `FieldVault.read`, so the read audit records each read and each refusal.
- `GET /api/conversations/leaders?period=15d|month|quarter` lists every leader the viewer may follow with totals. `GET /api/conversations/leaders/:id` returns one leader; its `content` (meetings with their criteria, feedbacks given with quote and suggestion) is filled only when the viewer is that leader. `GET /api/conversations/mine` lists the viewer's own meetings. `GET /api/conversations/:id` returns one conversation to its participants only, with the link to the original.
- Each leader comes with alerts: `no_conversation` (people past the minimum without a meeting or chat with their leader, counted from the first conversation Colmeia received or the start date) and `weak_criterion` (a criterion met in fewer than half of at least two meetings of the period). Severe conduct becomes a `conduct` alert that points to the conversation and the second, never the text (decision 14); the people team reads it at `GET /api/conversations/alerts` and marks it seen with `POST /api/conversations/alerts/:id/seen`.
- Notes from the people team (#95): a conversation that no recorder saw (in person, by phone) becomes a short note about a person, with who held it (`heldWith`, optional), the day, the kind (`conversation` or `feedback`) and the text, sealed in `conversation_notes.content` (tier `development`, subject the person). Only `people_team` writes one (`POST /api/conversations/notes`), and only who wrote it changes or removes it (`PUT` and `DELETE /api/conversations/notes/:id`); leaders never fill it (decision 7). `GET /api/conversations/notes?personId=` follows `canRead(viewer, personId, 'development')`: the person, the leaders above and the people team. A note held with the person's leader counts as a contact of that leader, with channel `note`.
- The signals of a conversation are sealed in `conversations.signals` (tier `development`, subject the leader) and each feedback in `conversation_feedbacks.content` (subject who received it). Participants, dates and kinds stay `general`. The tables `conversation_rubric_versions`, `conversations`, `conversation_feedbacks`, `conversation_alerts` and `conversation_notes` belong to conversations.

## What reviews offers

- Probation (#100): every person has checkpoints at 45 and 90 days after the start date. The decision is due on the last day of each (start date plus 44 and plus 89 days). Ten days before, the agent asks the person and their leader in a Slack direct message how it is going; their replies in the thread, or the next direct message while the question waits, are the answers. When both answered, or five days before the due day, the agent reads the checkpoint: the hiring evidence (screening score, summary and criteria; sales call and coding trial scores and summaries) beside the answers, the people team notes and how many one-on-ones and feedbacks the person had (counts only, never their content, decision 18). It writes two to six rows (`topic`, `atHiring`, `today`, `signal` `ok`, `watch` or `risk`), `risk`, `riskReason`, `suggestion` and `summary`. Without AI the checkpoint becomes ready with `reading: null`.
- A probation opens by itself when the admission completes (`admission_completed`), and the people team opens one by hand with `POST /api/reviews/probation` `{ personId, startDate? }` (201; 409 when one is open or the period is over). The people partner of the hiring opening, or the people team member who opened it by hand, is called in Slack when the reading shows a risk, when the decision is late and when the leader ends the probation. The leader gets the reading in their Slack thread with the due day.
- Who reads it: `canReadAssessment` in `src/core/policy.ts`, the leaders above and the people team, never the person (the person only answers in Slack and is told who reads). Admin reads nothing. `GET /api/reviews/probation?status=open|all` lists the periods the viewer may read with `person` (with `positionTitle` and `teamName`), `leader`, `startDate`, `day` (today, capped at the last day), `lastDay`, `endsOn`, `status` (`open`, `confirmed`, `ended`, `cancelled`), `current` (`day`, `dueOn`, `status`), `risk` (of the latest reading), `waitingDecision` and `overdue`. `GET /api/reviews/probation/:id` adds `source`, `partner`, `hiring` (or null), `activity` (`oneOnOnes`, `lastOneOnOneAt`, `feedbacksReceived`), `canDecide`, `canCancel`, `closedAt`, `cancelReason` and `checkpoints` (`day`, `askOn`, `readOn`, `dueOn`, `status` `scheduled`, `asking`, `ready`, `decided`, `missed` or `closed`, `checkins` with `respondent`, `person`, `askedAt`, `answeredAt`, `answer`, `reading`, `decision`, `decisionNote`, `decidedBy`, `decidedAt`, `calledAt`, `overdueCalledAt`). Refusals answer 403 and land in the read audit.
- `POST /api/reviews/probation/:id/checkpoints/:day/decision` `{ decision: 'continue' | 'end', note? }` is for the same readers, once the checkpoint is `asking` or `ready` (409 otherwise). `end` closes the probation and its later checkpoints; `continue` on the last open one confirms it. `POST /api/reviews/probation/:id/cancel` `{ reason }` is for the people team; a person who leaves closes their probation as cancelled.
- The answers, the reading and the decision note are sealed (tier `development`, subject the person). Dates, statuses and the decision stay `general`. The tables `probation_periods`, `probation_checkpoints` and `probation_checkins` belong to reviews.
- Performance review (#96, decision 19): the people team creates a cycle (`POST /api/reviews/performance/cycles` with `name`, `periodStart`, `periodEnd`, `signBy`, `calibrationOn`, `conversationsBy`, `minTenureDays` default 90 and an optional `model`) and changes it with `PUT /cycles/:id` until it opens. The model is a list of criteria (`key`, `name`, `detail`, `axis` `performance` or `culture`, at least one per axis); without one the cycle takes the starter model at `GET /cycles/model` (result and autonomy for performance, collaboration and communication for culture), an example until the people team brings its own. Levels are `below`, `meets` and `above`.
- `POST /cycles/:id/open` puts everyone present in the cycle, with their leader as reviewer, and leaves out with `excludedReason` who started less than `minTenureDays` before the end of the period (`too_new`), who is in an open probation (`probation`) and who has no leader (`no_leader`). The agent then drafts each review from the period: one-on-ones and results meetings (criteria met and agreements), feedbacks received, people team notes and, for people with less than a year, the hiring evidence. Each criterion gets a level, a text and the evidence it rests on (`kind`, `at`, `label`, `conversationId`, `quote`), plus `strongest` and `toDevelop`. The draft text never retells a one-on-one; a feedback quote stays in the evidence and only the people in that conversation see it (`quote: null` for everyone else). When every review of a leader is drafted, the leader gets one Slack message with the link `/reviews/cycles/:id`. Without AI the review starts empty.
- Who reads: the reviewer, the leaders above and the people team (`canReadAssessment`), never the person until it closes, and never their own review as people team. `GET /cycles` and `GET /cycles/:id` (with `counts` and `reviews`: `person`, `reviewer`, `status` `excluded`, `drafting`, `to_sign`, `signed` or `closed`, `placement`, `proposed`, `calibrated`) show only the reviews the viewer may read. `GET /api/reviews/performance/:id` returns `suggestion` (the AI draft), `content` (what the leader keeps), `placement` (`proposed` and `calibrated`, each `{ performance, culture }`) and `canEdit`, `canSign`, `canCalibrate`, `canClose`.
- The reviewer or a leader above edits with `PUT /:id` (`criteria` with every `key` of the model once, `level` or null and `text`, `strongest`, `toDevelop`) and signs with `POST /:id/sign` once every criterion has a level. Signing proposes the nine-box cell (the rounded mean of the levels of each axis) and writes `review_signed` on the timeline. The people team moves the cell with `PUT /:id/placement` and closes the review with `POST /:id/close`; `POST /cycles/:id/close` closes the cycle.
- `GET /api/reviews/performance/mine` gives the person their closed reviews: each criterion with name, level, text and evidence (quotes only of conversations they were in), `strongest` and `toDevelop`. The placement never reaches the person.
- The draft, the content and the placement are sealed (tier `development`, subject the person). The cycle, its model, statuses and dates stay `general`. The tables `review_cycles` and `performance_reviews` belong to reviews.

## What org offers

- `/api/org/*` runs behind `requireViewer`: `GET /chart` (the org chart), `GET /office` (the office map with who sits at each desk) and `GET /office/plan` (the editable office plan). The org module is mounted with `createOrgModule({ pool, core })` (`src/org/module.ts`).
- `PUT /api/org/office/plan` replaces the whole plan in one transaction. Only `people_team` and `admin` save it. The body carries the `revision` it was read at; an older revision answers 409 `stale_plan`, a person who is not in `people` answers 422 `unknown_people`, and a plan that seats one person at two desks or puts two desks in one place answers 400 `invalid_plan`.
- `PUT /api/org/office/my-desk` lets any signed-in person take a free desk, move to another or leave theirs with `{ deskId }` (`null` leaves). It only touches the viewer's own seat; a body that names anyone else answers 400 `invalid_request`. A person keeps one desk, so taking one frees the old one. A desk someone sits at answers 409 `desk_taken`; a desk with a people team note, or kept for someone who has not started, answers 409 `desk_reserved`; a desk not in the plan answers 404 `unknown_desk`. These answers carry the fresh office map. A person who has not started answers 403 `not_present`. The change locks the plan like a whole-plan save and moves the `revision` on, so an editor on an older revision gets 409 `stale_plan`.
- The tables `office_plan`, `office_floors`, `office_rooms`, `office_zones`, `office_islands`, `office_desks` and `office_seats` belong to org. They hold the shape of the office (floors, rooms, zones, islands of desks with the team name and their grid) and the seat of each person. Every value is tier `general`. Other modules read the plan through the routes above, never the tables.

## What access offers

- `AccessModule.personAccess(personId)` (`src/access/index.ts`, served by `AccessService.personAccess`) answers `Promise<{ pending: { systemId, name }[], granted: { systemId, name }[] }>` for one person. It is an in-process call for other modules, without a viewer and without an HTTP route.
- `pending` lists the systems with an open grant task, from the package or asked by the people team. `granted` lists the systems with an active grant. A grant with an open revoke task stays in `granted` until the revoke is done. Revoked grants and done or dismissed tasks are in neither list.
- Both lists are sorted by system name, with one entry per system. `name` is the name in the access directory, or the `systemId` when the system is missing there. An unknown person answers two empty lists.
- The tables `access_systems`, `access_packages`, `access_package_items`, `access_grants` and `access_tasks` belong to access. Every value is tier `general`. Other modules read them through the call above, never the tables.

## What careers offers

- `/public/careers` and `/public/careers/openings/:slug` serve the careers page and each published opening without sign-in. The page text comes from `CAREERS_CONTENT`; without it the routes are not mounted.
- `/public/careers/pages/:page` serves the published version of a public page template (`careers`, `opening`) without sign-in. The browser fills it and shows it in a sandboxed frame without scripts.
- `/api/careers/pages/*` runs behind `requireViewer` and only `people_team` and `admin` use it: list, versions, save, publish and a cleanup preview of the page templates.
- `PagesService.messageTemplate(page)` hands the published template of `feedback`, `offer` and `invite` to whoever sends those messages. Every stored template already passed the HTML and CSS cleanup.
- The tables `careers_pages` and `careers_page_versions` belong to careers. Templates are company text, tier `general`; they hold no people data.
- `POST /hooks/careers/reviews/inbound` takes a Glassdoor alert e-mail with the bearer token `CAREERS_REVIEW_INBOUND_TOKEN` and posts one message per new review to `CAREERS_REVIEW_ALERT_WEBHOOK_URL`. The e-mail is not stored.

## What MCP offers

- `/mcp` serves MCP over streamable HTTP for company assistants (`docs/mcp.md`). Each call acts as the person who signed in, and each tool calls the `/api` routes of the owning module in process, so a new tool needs no change in that module.
- `/oauth/*` and `/.well-known/oauth-*` are the authorization server of MCP. The sign-in is the Google sign-in of the web, which returns to `/oauth/authorize` through `/auth/google/start?return_to=`.
- The tables `mcp_clients` and `mcp_grants` belong to mcp.
- The careers page format that the MCP tools and the zip upload follow is `docs/careers-pages.md`.
