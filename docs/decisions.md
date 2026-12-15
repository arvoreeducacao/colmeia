# Decisions

Settled decisions. Do not reopen them in code; open an issue instead.

| # | Decision | Why |
|---|---|---|
| 1 | The repository is public under the MIT license from the first commit. | The system is built to be reused by other companies. Public code forces the data rules in `AGENTS.md`. |
| 2 | Same stack as the company's other open tools: Node 22, Hono, React with Vite, PostgreSQL, zod, Vitest, Biome. | Both maintainers and their agents already know it. |
| 3 | Enxame has its own database. No shared database with other systems. | Sensitive people data must not sit next to data that more people can read. |
| 4 | Every field above `general` is encrypted by the application, one key per tier, and only the service can use the keys. | A database copy or an engineer's session must not reveal people data. |
| 5 | One access policy function decides every read of people data. | Access rules spread across modules drift apart. |
| 6 | Requests become cards on the company request board; flows are templates the people team configures. | Requests to the people team are tracked like any other request, and the team changes flows without code. |
| 7 | No button to register a one-on-one or feedback. Signals come from meeting recorders and chat, per rubric. | Forms are not filled; the conversations already happen. |
| 8 | Transcripts are read at processing time and not stored. Only findings with a pointer are kept. | Less sensitive data at rest; the original stays with the recorder. |
| 9 | Groups appear in aggregates only, below a minimum size they are hidden. | Climate and development data must not identify a person. |
| 10 | The time clock stays with a certified provider; Enxame imports its data through the provider API. | Labor law requires a certified time clock. |
| 11 | Anyone in the company domains signs in, and the first sign-in registers the person as an employee. | Everyone in the company uses Enxame; an employee only reads general data of others, so open sign-in exposes nothing sensitive. |
| 12 | AI works inside each job and reaches people through Slack and MCP. Enxame has no agent chat page, copilot panel, assistant side sheet or Agents menu. | An agent screen makes people go to the AI instead of the AI doing the work where it happens, and it duplicates the doors in `docs/architecture.md`. |

## Open

| Topic | Waiting for |
|---|---|
| Format of the performance review cycle | people team |
| Who receives the listening channel | people team and legal |
| Minimum group size for aggregates (3 or 5) | people team |
| How much of a one-on-one the people team sees beyond aggregates | people team |
| Rubrics for one-on-one, feedback and results meetings, and the alert period without a development conversation (15 or 30 days) | people team |
| Whether recording leadership conversations becomes mandatory, in the AI use policy | people team |
| Whether the people team is alerted about severe conduct seen in conversations | people team and legal |
| Climate survey cadence: twice a year, short pulses, or both | people team |
| Whether climate reads chat and meetings beyond survey answers | people team |
| Whether the listening channel runs in house or with a third party | people team and legal |
| Whether leaders see the pay history of their team (today only the person and payroll) | people team |
| Criteria for a talent alert | people team |
| How development plans and career paths work | people team |
| How long candidate history is kept after an opening closes | people team and legal |
| Which filters openings use (AI use, English by audio) | people team |
| Whether the second company of the group is in Enxame from the start | people team |
