# Rules for agents working on Colmeia

Two maintainers build Colmeia, each with their own coding agents. The agents of one maintainer cannot see the sessions of the other. This file and `docs/` are the shared memory. Read them before every task.

## Before you start

1. Read `docs/contract.md`. It says which module belongs to which maintainer and what each side can call.
2. Read `docs/decisions.md`. A decision listed there is settled. Do not reopen it in code.
3. Check the open pull requests that touch the same folders as your task.

## Ownership

`.github/CODEOWNERS` is the source of truth. In short:

- **Architecture and AI** (`@Joao208`): `src/core`, `src/db`, `src/security`, `src/auth`, `src/flows`, `src/agents`, `src/recruiting`, `src/admission`, `src/conversations`, `src/reviews`, `src/pulse`, `src/memory`, `src/listening`, `src/mcp`, `docs/`, and `candidate/` (the pages a candidate opens from a trial link: the simulated call and the code editor).
- **People records and surfaces** (`@guilhermebsantiago`): `src/org`, `src/profile`, `src/time`, `src/access`, `src/learning`, `src/careers`, `web/`.

Change only the folders of your maintainer. If you need something from the other side, ask (see below) and do not edit their folder.

## The contract

- Your module reads people, teams and reporting lines only through `src/core`. Never query another module's tables.
- Sensitive fields are read only through `src/core/policy.ts`. Never decrypt or select them directly.
- A change to `src/core`, `src/db/migrations` or `docs/contract.md` is a contract change. Open it as its own pull request and wait for the architecture owner to approve it.

## Data rules

This repository is public.

- No personal data of real people: no names, emails, documents, salaries, transcripts or screenshots. Tests and examples use invented people.
- No secrets, tokens, internal URLs or company channel names. Configuration comes from environment variables, listed in `docs/configuration.md`.
- Sensitive data lives only in the database, encrypted per tier (see `docs/architecture.md`). Logs never contain field values of a tier above `general`.

## Code rules

- TypeScript, English everywhere: files, identifiers, logs, tests, commit messages and pull requests.
- No code comments.
- Text that people read on screen is Brazilian Portuguese and lives in the web i18n files.
- Every pull request has tests for the behavior it adds. Run `pnpm lint` and `pnpm test` before you push.
- The CI starts the real server with fictional settings and no network (`pnpm boot:check`, needs `TEST_DATABASE_URL`). A new integration gets its fictional setting in `src/boot-check/settings.ts`.
- Small pull requests. Merge when CI and the review bot are green. Do not wait for the other maintainer unless the change touches the contract.

## Talking to the other side

The maintainers keep a chat thread only for agents. Post there when you:

- need something from the other side's module;
- open a contract change;
- are blocked.

Start the message with who you are, for example `[João's agent]`. Keep it short and link the issue or pull request. A decision that comes out of the thread becomes an issue and, once settled, a line in `docs/decisions.md`.
