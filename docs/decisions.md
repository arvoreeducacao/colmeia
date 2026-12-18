# Decisions

Settled decisions. Do not reopen them in code; open an issue instead.

| # | Decision | Why |
|---|---|---|
| 1 | The repository is public under the MIT license from the first commit. | The system is built to be reused by other companies. Public code forces the data rules in `AGENTS.md`. |
| 2 | Same stack as the company's other open tools: Node 22, Hono, React with Vite, PostgreSQL, zod, Vitest, Biome. | Both maintainers and their agents already know it. |
| 3 | Colmeia has its own database. No shared database with other systems. | Sensitive people data must not sit next to data that more people can read. |
| 4 | Every field above `general` is encrypted by the application, one key per tier, and only the service can use the keys. | A database copy or an engineer's session must not reveal people data. |
| 5 | One access policy function decides every read of people data. | Access rules spread across modules drift apart. |
| 6 | Requests become cards on the company request board; flows are templates the people team configures. | Requests to the people team are tracked like any other request, and the team changes flows without code. |
| 7 | No button to register a one-on-one or feedback. Signals come from meeting recorders and chat, per rubric. | Forms are not filled; the conversations already happen. |
| 8 | Transcripts are read at processing time and not stored. Only findings with a pointer are kept. | Less sensitive data at rest; the original stays with the recorder. |
| 9 | Groups appear in aggregates only, below a minimum size they are hidden. | Climate and development data must not identify a person. |
| 10 | The time clock stays with a certified provider; Colmeia imports its data through the provider API. | Labor law requires a certified time clock. |
| 11 | Anyone in the company domains signs in, and the first sign-in registers the person as an employee. | Everyone in the company uses Colmeia; an employee only reads general data of others, so open sign-in exposes nothing sensitive. |
| 12 | AI works inside each job and reaches people through Slack and MCP. Colmeia has no agent chat page, copilot panel, assistant side sheet or Agents menu. | An agent screen makes people go to the AI instead of the AI doing the work where it happens, and it duplicates the doors in `docs/architecture.md`. |
| 13 | Every meeting recorded by the company recorder is processed by Colmeia, including compliance signals; recording leadership conversations is part of the AI use policy and everyone is told. | Signals and compliance issues must not depend on someone choosing to share a meeting. |
| 14 | Replaced by decision 33. Severe conduct seen in a conversation raised an alert to the people team with a pointer, never the text. | The people team already handles these cases; the alert only makes sure nothing is missed. |
| 15 | Leaders do not see the pay history of their team; only the person and payroll do. | Pay is the most sensitive tier; leaders do not need history to lead. |
| 16 | Climate reads chat and meetings beyond survey answers, only as aggregates per group, never per person. People connect their own Slack with OAuth, and signing in can offer Google and Slack together. | Surveys miss what conversations show; aggregates keep people unidentifiable. |
| 17 | Rubrics for one-on-one, feedback and results meetings are drafted by AI from the people team's material and approved by the people team; the alert period without a development conversation is 30 days. | AI drafts, people approve. |
| 18 | The people team sees aggregates and alerts from one-on-ones, never their content. | A one-on-one is a safe space between leader and person. |
| 19 | The performance review is drafted by AI from the whole year of conversations, the leader validates it, and the quadrants stay. | Removes recency bias and leader time, keeps the comparison the people team needs. |
| 20 | Climate runs a survey twice a year plus short pulses. | Long surveys for trends, pulses for quick reads. |
| 21 | The minimum group size for aggregates is 5. | Groups of 3 are easy to re-identify. |
| 22 | The listening channel runs with a third party. | Legal protection and trust for whoever reports. |
| 23 | Candidate history is kept for 2 years after an opening closes, pending legal review. | Enough to reuse good candidates, short enough for data minimization. |
| 24 | Opening filters (AI use, English by audio) exist and are configured per opening. | Each opening has different requirements. |
| 25 | Both companies of the group are in Colmeia from the start, with both email domains. | They share the people team and the processes. |
| 26 | The system is called Colmeia; it was called Enxame until December 2026. The encryption labels (`enxame` in the key context and in the field cipher) keep the old name. | Changing those labels makes every stored sensitive field unreadable. |
| 27 | Each opening chooses how the devolutiva reaches a rejected candidate: e-mail only (the default), WhatsApp and e-mail, or WhatsApp with e-mail when WhatsApp cannot go. It uses only the channels that already exist, and the people team still approves every devolutiva. | Every candidate leaves an e-mail, while WhatsApp refuses free text 24 hours after the candidate's last message, so WhatsApp cannot be the only path. |
| 28 | An opening may go out and find people. The agent searches only pages people published themselves, never inside LinkedIn and never through data brokers; LinkedIn profiles it meets are left for a person to message by hand. The first contact goes only by e-mail, from the Gmail of who opened the opening, after the people team approves the batch; WhatsApp starts only after the person applies. Every message says where the contact was found and carries a one-click opt-out, and people who did not apply are deleted after 90 days. | Legitimate interest under the data protection law needs data minimization, transparency and an easy objection; LinkedIn forbids automated access and messages, and WhatsApp forbids business-initiated messages without opt-in. |
| 29 | Every interview Colmeia books is recorded by the company meeting recorder. The invite and the message to the candidate say so before the conversation, and the interviewer removes the recorder from the call when the candidate asks. Unlike conversation signals (decision 8), the video and the transcript of a hiring interview are kept, sealed (tier `personal`), readable only by the people team and the interviewers of that interview, and deleted with the candidate history; the recorder keeps no copy once Colmeia has it. Everyone who follows the application reads the AI summary and signals. | Hiring decisions need the evidence behind them, and interviews must not depend on someone remembering to turn a recorder on. |
| 30 | An opening may contact people through LinkedIn from the account of who leads it, which that person connects in the company LinkedIn service. The service sends an invite with a short note and, once accepted, one message with the application link, within its per-account daily caps, warm-up and business hours. Accounts connected for this system are never used by the CRM, and CRM accounts are never used here. People without a connected account keep the manual approach. | Decided by the architecture owner: the e-mail goes from the Gmail of who opened the opening, LinkedIn from the account of who leads it, as in the CRM. |
| 31 | The agent contacts the people it found for an opening by itself, within the daily caps and business hours, unless the opening asks for approval of the first contact. New openings start without approval; the leader of the opening or the people team turns it on in the opening setup. | Decided by the architecture owner: approving every batch was a manual step the AI should do, as in the CRM. |
| 32 | Colmeia has no goals or OKRs. The goals screens, routes, AI jobs and decision items are removed; the goal tables and their data stay in the database untouched. | Decided by the architecture owner. |
| 33 | Severe conduct seen in a conversation raises an alert only to who receives the listening channel, never to the people team, with a pointer and never the text. This replaces decision 14. The agent action log no longer records how many conduct moments a meeting had. The next steps move each case into a sealed vault that only those recipients open, with a key Colmeia can only encrypt with. | Decided by the architecture owner with the people team: a harassment case must reach only its designated recipients, and nobody else, the architecture owner included, reads it. |

## Open

| Topic | Waiting for |
|---|---|
| Who receives the listening channel | people team and legal |
| Criteria for a talent alert | people team |
| How development plans and career paths work | people team |
