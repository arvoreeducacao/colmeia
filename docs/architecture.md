# Architecture

Colmeia is the people operations system of a company that works with AI agents. People ask for an outcome ("a junior SDR who starts in January"), agents run the steps, and people approve at the points the people team marks. It replaces an applicant tracking system and a people management suite, and adds what those tools cannot do: it reads the work that already happens in meetings and chat instead of asking people to fill forms.

## Stack

One Node 22 process, TypeScript, [Hono](https://hono.dev) for HTTP, React with Vite for the web, PostgreSQL for storage, zod for every boundary, Vitest and Biome. Slack and MCP are the two doors for people and agents outside the web.

| Module | Path | Role |
|---|---|---|
| Core | `src/core` | People, teams, positions, reporting lines, the person timeline and the access policy |
| Storage | `src/db` | PostgreSQL connection and SQL migrations |
| Security | `src/security` | Field encryption per tier, key access, the read audit |
| Auth | `src/auth` | Google sign-in limited to the company domain, sessions, roles |
| Flows | `src/flows` | Flow templates, plans, steps, approval points |
| Agents | `src/agents` | The agents that run flow steps and the model gateway |
| Recruiting | `src/recruiting` | Openings, candidates, stages, AI screening, scheduling, assessments |
| Admission | `src/admission` | Contract signature, documents, first-week meetings |
| Conversations | `src/conversations` | Signals from meeting recorders and chat, per rubric |
| Reviews | `src/reviews` | Probation check-ins, performance review cycles and AI drafts the leader signs |
| Pulse | `src/pulse` | Climate surveys by conversation and short pulses |
| Memory | `src/memory` | What agents know about each person to talk to them in their own way |
| Listening | `src/listening` | The listening channel for reports |
| MCP | `src/mcp` | MCP server for company assistants |
| Org | `src/org` | Org chart and office map read models |
| Profile | `src/profile` | The person page and the leader view of a person, with education, salary history and self-declared data |
| Time | `src/time` | Time clock sync from the certified provider, time off |
| Access | `src/access` | System access per person and access packages per position |
| Learning | `src/learning` | Training tracks and progress |
| Careers | `src/careers` | Public careers page and employer brand alerts |
| Web | `web` | The React interface |

## Data protection

People data is the most sensitive data the company holds. The design starts from three rules: the engineering team cannot read it, a database copy reveals nothing, and every read of a sensitive value leaves a trace.

### Tiers

Every field belongs to one tier. The tier decides who can read it and which key encrypts it.

| Tier | Examples | Who can read |
|---|---|---|
| `general` | name, preferred name, position, team, leader, work email, start date | everyone signed in |
| `personal` | address, phone, birth date, documents, emergency contact | the person, people team, payroll |
| `pay` | salary and its history | the person, payroll |
| `health` | medical certificates, leaves | the person, payroll |
| `self_declared` | diversity self-declaration | the person; others only in aggregates |
| `development` | feedback signals, one-on-one quality, review drafts, development plan | the person, leaders above in the chain, people team |
| `listening` | listening channel reports and conduct cases | only the designated recipients, sealed end to end |

The policy lives in one function, `canRead` in `src/core/policy.ts`, with tests for every tier and role. No module decides access on its own.

### Encryption and storage

- Colmeia has its own PostgreSQL database. No other system shares it.
- Every field above `general` is encrypted by the application before it reaches the database (envelope encryption with a cloud key management service, one key per tier).
- Only the service identity of Colmeia can use the keys. Engineers have no key permission, so a database session shows ciphertext.
- Each decryption of a value writes a row to the read audit: who, whose data, which field, for which screen or agent call.
- Data keys are reused for a few minutes per tier, so a screen with many values does not call the key service for each one.
- A value that must be found (a candidate e-mail or phone) also gets a blind index, an HMAC with a key that is itself sealed, so lookups never need the plain value in the database.
- The `listening` key opens a report only for the designated recipients and for whoever holds its protocol and key, so not even an administrator of the system reads the reports. This server sealing stays only until a recipient has a key.
- Listening reports and conduct cases are sealed end to end (decision 34). Each recipient has an X25519 key pair made in the browser. The private key leaves the browser only wrapped with AES-256-GCM under a key made from a passkey secret (WebAuthn PRF) and a PIN, or from a long phrase. The server stores the public keys and the wrapped private keys and cannot open anything. Content is sealed with a random key and AES-256-GCM, and that key is wrapped for each reader with HPKE (RFC 9180). The readers are the recipients with a key (minus the ones the reporter excluded), one recovery key held by one person and, for reports, the reporter key derived from protocol and key. Not even an administrator of Colmeia or of the cloud account reads a stored report.
- The listening screens hold the unlocked private key only in memory of the open tab (`web/src/features/listening/vault-session.ts`). It locks after 15 minutes without a click or key press and on request, and the bytes are zeroed. Unlocking reads the PRF secret of the passkey, asks for the PIN, opens the wrapped key and checks that its public key is the one the server holds before it starts the session. A mismatch is shown as a warning and never starts the session. Right after an unlock the browser shares the pending grants with the other readers. A browser without PRF creates the key with a phrase instead of a PIN.
- The server sees the text of a report only when it arrives (the page or Slack). It seals the text at once and keeps no clear copy. Reports sealed before any key existed are converted by a background job, and the old ciphertext is overwritten.
- One person from legal keeps the recovery code (160 bits); only its public key reaches the server. Any use of the code, any new recipient key and any change of the recovery key or its holder is told to every recipient in Slack with a short fingerprint.
- `src/e2e` holds the crypto that the server and the browser share. It uses only WebCrypto and audited libraries: `@hpke/core`, `@hpke/dhkem-x25519`, `@noble/curves` and `@noble/hashes`.

### Aggregates first

Reports about groups show aggregates only, and a group with fewer people than the minimum size (5) is hidden. A group is also hidden when subtracting the groups shown below it from it would leave between one and four people, so no small group is read by difference (`shownGroups` in `src/core/groups.ts`). People data from conversations reaches screens as signals per rubric, never as transcripts.

## Flows and agents

Every request becomes an outcome with a plan.

1. Someone asks in Slack or on the web: an opening, a promotion, time off, an offboarding.
2. The request becomes a card on the people team's request board, so it is tracked like any other request in the company.
3. The agent picks the flow template the people team configured for that kind of request and writes a plan: steps, who does each one, and where a person must approve.
4. The agent runs its steps, reports progress on the card, and stops at each approval point.
5. When a person rejects or corrects an agent output, the reason is stored and becomes context for the next run of that flow.

Agents call models through the company AI gateway, one key per feature. Prompts are in English. Every agent action is recorded with its inputs and outputs, except values above the `general` tier, which are recorded by reference.

## Conversation signals

Leadership development does not depend on forms. Colmeia reads what already happens:

- Meeting recorders: any recorder that exposes transcripts through an API. Colmeia reads the transcript at processing time and does not keep it.
- Chat: messages in channels the person is in, with the same rule.

For each conversation, Colmeia stores the findings of each rubric (one-on-one, feedback, results meeting) with a pointer to the meeting and the time range, not the text. Leaders and the people they lead see their own signals. The people team sees aggregates and alerts, such as a leader with no development conversation with someone for more than the configured number of days. Reading the original conversation is an exception: it needs two approvals and is audited.
