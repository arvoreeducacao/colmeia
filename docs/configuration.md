# Configuration

Every setting comes from an environment variable. Secrets never go in the repository.

| Variable | Required | Default | Meaning |
|---|---|---|---|
| `PORT` | no | `3000` | HTTP port |
| `DATABASE_URL` | yes | none | PostgreSQL connection string; migrations run at start |
| `TEST_DATABASE_URL` | no | none | PostgreSQL for tests; each test file creates and drops its own schema |
| `BASE_URL` | yes in production | `http://localhost:3000` | Public address; the Google callback is built from it |
| `SESSION_SECRET` | yes for sign-in | none | At least 32 characters; signs the sign-in state |
| `GOOGLE_CLIENT_ID` | yes for sign-in | none | OAuth client of the company Google workspace |
| `GOOGLE_CLIENT_SECRET` | yes for sign-in | none | Secret of that client |
| `GOOGLE_ALLOWED_DOMAINS` | yes for sign-in | none | Comma separated company domains |
| `GOOGLE_CALLBACK_PATH` | no | `/auth/google/callback` | Callback path registered in the OAuth client |
| `AI_GATEWAY_API_KEY` | yes for agents | none | Key of the company AI gateway for this feature; without it the agents are off and their routes answer 503 |
| `AI_GATEWAY_BASE_URL` | no | `https://ai-gateway.vercel.sh` | Address of the AI gateway (Anthropic Messages API compatible) |
| `AI_MODEL` | no | `anthropic/claude-opus-5.5` | Model the agents call through the gateway |
| `ROLE_GRANTS` | no | none | Comma separated `email:role` pairs granted at sign-in, for example the first people team members |
