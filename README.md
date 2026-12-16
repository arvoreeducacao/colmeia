# Colmeia

Open people operations for teams that work with AI agents. Someone asks for an outcome, such as a new hire who starts in January, and agents run the steps: they write the opening, screen candidates, schedule interviews and prepare the admission. People approve at the points the people team chooses.

Colmeia also reads the work that already happens. Leadership signals come from meeting recorders and chat, measured against rubrics the people team writes, instead of forms that nobody fills.

## Status

Early. The core model, the access policy and the contract between modules are in place. See `docs/`.

- `docs/architecture.md`: modules, data protection and how agents run flows
- `docs/contract.md`: what each module offers and may call
- `docs/decisions.md`: settled and open decisions
- `AGENTS.md`: rules for coding agents working on this repository

## Run

```bash
pnpm install
pnpm build
pnpm start
```

## Test

```bash
pnpm lint
pnpm test
```

## License

MIT
