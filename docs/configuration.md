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
| `WHATSAPP_CLOUD_TOKEN` | yes for WhatsApp | none | WhatsApp Cloud API token of the business account that owns the recruiting number |
| `WHATSAPP_CLOUD_PHONE_NUMBER_ID` | yes for WhatsApp | none | Id of the recruiting number; webhooks for other numbers are ignored |
| `WHATSAPP_CLOUD_APP_SECRET` | yes for WhatsApp | none | App secret that signs the webhooks (`X-Hub-Signature-256`) |
| `WHATSAPP_CLOUD_VERIFY_TOKEN` | yes for WhatsApp | none | Token Meta sends when the webhook at `/public/recruiting/whatsapp/webhook` is registered |
| `WHATSAPP_CLOUD_GRAPH_URL` | no | `https://graph.facebook.com/v25.0` | Graph API address |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | yes for scheduling | none | Service account key (JSON) with domain-wide delegation for Calendar |
| `RECRUITING_CALENDAR_ORGANIZER` | yes for scheduling | none | Workspace user who owns the interview invites; free/busy is read as this user |
| `RECRUITING_MAILBOX` | yes for e-mail | none | Mailbox the recruiting agent writes from and reads replies in |
| `RECRUITING_MAIL_CLIENT_ID` | yes for e-mail | none | OAuth client that holds the mailbox consent |
| `RECRUITING_MAIL_CLIENT_SECRET` | yes for e-mail | none | Secret of that client |
| `RECRUITING_MAIL_REFRESH_TOKEN` | yes for e-mail | none | Refresh token of the mailbox, scopes `gmail.send` and `gmail.modify` |
