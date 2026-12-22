# People base import

Colmeia takes its first people base from the people management suite the company is leaving. The import lives in `src/people-import` and writes only through `CoreStore` (`upsertTeam`, `upsertPosition`, `upsertPerson`, `writeField`, `appendEvent`). A contact field that the person changed in Colmeia is never written over by the import.

## How to run it

`POST /api/people-import/teamguide` with the export as the JSON body. Only `people_team` and `admin` can call it.

- Without a query, it is a dry run: it answers the counts and the problem rows and writes nothing.
- With `?write=true`, it writes the same plan and answers what it wrote.

Run the dry run first, read the counts, then write. A second run with the same export changes nothing: people match by work e-mail, and teams, positions and events have stable ids.

The export file holds personal data. Keep it out of the repository and delete it after the import.

## The export

One JSON object. Unknown keys are dropped when it is read, so the file can carry more than the import uses.

| Key | Content |
|---|---|
| `source` | `"teamguide"` |
| `takenAt` | when the export was read |
| `teams[]` | `id`, `name`, `parentId`, `leader` (`id`, `contactEmail`) |
| `roleLevels[]` | `id`, `name` |
| `resignations[]` | `employee`, `date`, `type` (`FIRED`, `LEFT`, `CONTRACT_END`, `COMMON_AGREEMENT`), `reasonType`, `lastTeam` |
| `employees[]` | `id`, `name`, `socialName`, `contactEmail`, `telephone`, `birthDate`, `address`, `admissionDate`, `resignated`, `workleave` (`startDate`, `endDate`), `position` (`id`, `name`), `positionHistory[]`, `roleLevelHistory[]` (`roleLevel`, `startDate`, `reason`), `teams[]`, `exMembers[]` (`team`, `memberStartDate`, `memberEndDate`), `leaders[]` |

## What it writes

| Colmeia | From |
|---|---|
| `Team` | each team, parents first; `leadId` is the team leader |
| `Position` | position name and the latest level; `track` is `leadership` when a holder leads a team. A position that exists keeps the name, level and archived state it has in Colmeia, and a renamed one is found by its former name |
| `Person` | one per work e-mail. The active record wins over older ones of the same e-mail. `preferredName` is the social name. `status` is `offboarded` with a resignation, `on_leave` inside a leave, otherwise `active`. A person in `candidate_hired` or `onboarding` keeps that status. The seniority set in Colmeia is kept |
| `PersonField` | `phone`, `birth_date` and `address` for people who did not leave; `exit_type` and `exit_reason` for people who left. All sealed at tier `personal` |
| `position_changed` | position and level history, one event per date, with the reason |
| `team_changed` | each move to another team |
| `offboarded` | only the exit date, because every employee reads it. The type and reason stay in the sealed fields |

Salary, documents, diversity and health data are out of scope. The employer and contract type wait for the contract change of `Person` (#90).

## Problem rows

The answer lists each row the import had to skip or guess, by source id, never by name.

| Kind | What happened |
|---|---|
| `missing_email`, `invalid_email` | the row is skipped |
| `outside_domains` | imported; the e-mail is not in `GOOGLE_ALLOWED_DOMAINS` |
| `duplicate_email` | an older record of the same e-mail; its history goes to the same person |
| `unknown_leader` | the leader is not in the export; the person or team has no leader |
| `several_leaders`, `several_teams` | the team whose leader is the person's leader wins |
| `unknown_team` | a team of the person is not in the export |
| `leader_cycle` | a reporting cycle; the person with the lowest source id loses the leader |
| `no_start_date` | no admission date |
| `offboarded_without_exit` | marked as gone without a resignation; no end date |
