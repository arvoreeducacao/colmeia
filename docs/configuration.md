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
| `AI_VOICE_MODEL` | no | `anthropic/claude-haiku-5.5` | Fast model that speaks as the customer in the simulated sales call |
| `ROLE_GRANTS` | no | none | Comma separated `email:role` pairs granted at sign-in, for example the first people team members. Leave `listening_recipient` out: the people team sets recipients in Colmeia, and a grant here comes back at every sign-in |
| `WHATSAPP_CLOUD_TOKEN` | yes for WhatsApp | none | WhatsApp Cloud API token of the business account that owns the recruiting number |
| `WHATSAPP_CLOUD_PHONE_NUMBER_ID` | yes for WhatsApp | none | Id of the recruiting number; webhooks for other numbers are ignored |
| `WHATSAPP_CLOUD_APP_SECRET` | yes for WhatsApp | none | App secret that signs the webhooks (`X-Hub-Signature-256`) |
| `WHATSAPP_CLOUD_VERIFY_TOKEN` | yes for WhatsApp | none | Token Meta sends when the webhook at `/hooks/whatsapp` is registered |
| `WHATSAPP_CLOUD_GRAPH_URL` | no | `https://graph.facebook.com/v25.0` | Graph API address |
| `ADMISSION_WHATSAPP` | no | off | `on` also sends the documents request of an admission, and its reminders, on WhatsApp from the recruiting number. Off, the request goes only by e-mail. Outside the 24-hour window of the person, WhatsApp needs `ADMISSION_WHATSAPP_TEMPLATE` |
| `ADMISSION_WHATSAPP_TEMPLATE` | no | none | Name of the Meta approved template (`pt_BR`, parameters: first name and link) used outside the 24-hour window |
| `GOOGLE_SERVICE_ACCOUNT_KEY` | yes for scheduling | none | Service account key (JSON) with domain-wide delegation for Calendar. Invites are created as the first interviewer |
| `RECRUITING_TOKEN_KEY` | yes for e-mail | none | 32 random bytes in base64. Seals the Gmail tokens of the people who connect their mailbox. The sign-in OAuth client must also allow the redirect `/api/recruiting/mailbox/callback` and the Gmail API |
| `LINKEDIN_SERVICE_URL` | no | none | Address of the company LinkedIn service. With the next two, active sourcing searches LinkedIn and people who lead an opening can connect their own account |
| `LINKEDIN_SERVICE_TOKEN` | with the URL | none | Bearer token of this system in the LinkedIn service |
| `LINKEDIN_WEBHOOK_SECRET` | with the URL | none | HMAC secret the LinkedIn service signs its events with, checked on `/public/recruiting/linkedin/webhook` |
| `LINKEDIN_ACCESS_CLIENT_ID` | no | none | Service token id sent as `CF-Access-Client-Id` when the LinkedIn service sits behind an access gate |
| `LINKEDIN_ACCESS_CLIENT_SECRET` | with the id | none | Service token secret sent as `CF-Access-Client-Secret` |
| `ELEVENLABS_API_KEY`, `RECRUITING_VOICE_LLM_KEY` | yes for the simulated sales call stage | none | The voice provider key and the key it sends back when it asks for the customer's next line (32+ characters). Set both. If one is missing, the app still starts, logs a warning and the sales call stays off: a sales call stage records that it is off and waits for a person |
| `SANDBOX_CLUSTER`, `SANDBOX_TASK_DEFINITION`, `SANDBOX_SUBNET_IDS`, `SANDBOX_SECURITY_GROUP_ID`, `SANDBOX_SEALED_SECURITY_GROUP_ID`, `SANDBOX_PROXY_URL`, `SANDBOX_GATEWAY_URL` | yes for the coding interview stage | none | Where each candidate's isolated environment runs: the ECS cluster and task family built from `sandbox/`, the private subnets (comma separated), the security group of a candidate task (egress only to the proxy and the app), the sealed group that runs the hidden checks (no egress), the allowlist proxy, and the base URL, path included, at which tasks reach the app's `/sandbox/gateway` AI route (the proxy forwards only that path to the app). Also needs `AWS_REGION` and `SESSION_SECRET`, which signs the per-task agent tokens. If any is missing, the app still starts, logs a warning and the coding interview stays off |
| `RECORDER_API_URL`, `RECORDER_API_KEY`, `RECORDINGS_BUCKET` | yes for interview recording | none | The meeting recorder API (https, Attendee compatible) with a key of a project that only Colmeia uses, and the private bucket where the sealed interview videos live. Needs `AWS_REGION` and the Google calendar. If any is missing, the app still starts, logs a warning and interviews are not recorded |
| `RECORDER_ACCESS_CLIENT_ID`, `RECORDER_ACCESS_CLIENT_SECRET` | no | none | Service token headers when the recorder API sits behind an access proxy. Set both or neither |
| `RECORDER_LOGIN_GROUP` | no | none | Login group of the recorder, so the bot joins signed in with the company recorder account instead of as a guest |
| `RECORDER_ACCOUNT_EMAIL` | no | none | The recorder account. Colmeia invites it to every interview, so it joins without waiting to be admitted |
| `RECORDER_BOT_NAME`, `RECORDER_LANGUAGE` | no | `Gravador da entrevista`, `pt-BR` | Name the bot shows when it joins as a guest, and the caption language it records. When the captions come back empty and `ELEVENLABS_API_KEY` is set, the transcript comes from the audio |
| `KMS_KEY_ARN_PERSONAL`, `KMS_KEY_ARN_PAY`, `KMS_KEY_ARN_HEALTH`, `KMS_KEY_ARN_SELF_DECLARED`, `KMS_KEY_ARN_DEVELOPMENT`, `KMS_KEY_ARN_LISTENING` | yes in production | none | Key of each tier in the AWS key management service. Set all six or none; the service does not start with some of them. Credentials come from the default AWS SDK chain |
| `AWS_REGION` | with the keys | none | Region of the keys |
| `FIELD_KEY_LOCAL` | for local development without the keys | none | 32 random bytes in base64 that stand in for the six keys on a developer machine. Refused when `NODE_ENV` is `production` |
| `CAREERS_CONTENT` | yes for the careers page | none | JSON object with the careers page text (company name, headline, response days, benefits, rating, contact and talent pool links), validated by `careersContentSchema`. `ORG_NAME` fills the company name when the JSON has none. Without it, the careers page routes are off |
| `CAREERS_REVIEW_INBOUND_TOKEN` | yes for the review alert | none | At least 32 characters. The Gmail forwarder sends it as a bearer token to `/hooks/careers/reviews/inbound` |
| `CAREERS_REVIEW_ALERT_WEBHOOK_URL` | yes for the review alert | none | Slack incoming webhook (https) of the people team channel. Set it with the token, or neither |
| `CONVERSATIONS_INBOUND_TOKEN` | yes for conversation signals | none | At least 32 characters. The meeting recorder (or a chat bridge) sends it as a bearer token to `/hooks/conversations` and `/hooks/conversations/rubric`. Without it those routes are off and leaders see no signals |
| `COMPLIANCE_BUCKET`, `COMPLIANCE_KMS_KEY_ARN`, `COMPLIANCE_RECIPIENTS` | no | none | The compliance vault. `COMPLIANCE_BUCKET` turns it on and needs `AWS_REGION`. A case is sealed end to end for the recipients of the listening channel who have a key (decision 34) and written to the bucket with no key service call; the app only writes to the bucket and cannot open a case. `COMPLIANCE_KMS_KEY_ARN` and `COMPLIANCE_RECIPIENTS` are the fallback for the time before any recipient has a key: set both or neither. `COMPLIANCE_RECIPIENTS` lists `slug=work e-mail` pairs separated by commas, with the same slugs as the recipient roles of the account, and the app only encrypts with the key (`kms:Encrypt`). Without the bucket, conduct cases are not kept as evidence |
| `COMPLIANCE_KEEP_AUDIO` | no | off | Set to `on` and the answer of `POST /hooks/conversations` carries `keepAudio: true` for a meeting that has a compliance case, so the meeting recorder keeps its audio. Off, or without the vault, the field never goes out. The recorder then delivers the audio sealed to the channel key (`docs/audio-delivery.md`): the app signs an upload address and reads and deletes objects under `audio/` of `COMPLIANCE_BUCKET`, so its role needs `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` on `audio/*`, and any expiry rule of `cases/` should cover `audio/` too |
| `REQUEST_BOARD_MCP_URL` | no | none | MCP address (https) of the company request board. Each flow request opens a card there with `create_request`, writes progress with `comment_request` and closes it with `update_request_status`. Set it with the token, or neither; without them requests are not mirrored |
| `REQUEST_BOARD_TOKEN` | with the board | none | Bearer token of the request board, at least 16 characters, allowed on the boards the flow templates name |
| `IT_REQUEST_BOARD` | no | none | Board on the request board that receives the IT requests the flows prepare: accounts, equipment, onboarding kit and the end of access. Each one opens only after the people team approves it. Without it the request stays as a draft for the people team to send by hand |
| `TIME_ZONE` | no | `America/Sao_Paulo` | Time zone of the company calendar: the day a flow step runs, streaks of learning and the time clock |
| `PHISHING_SENDING_ENABLED` | no | `false` | Only `true` lets the e-mail steps of a track leave Colmeia. Otherwise a running track records each e-mail and sends nothing |
| `PHISHING_SEND_ALLOWLIST` | no | none | Comma separated addresses. When set, only these people receive the e-mail steps of any track, bait or plain |
| `PHISHING_EMAIL_PROVIDER` | no | `log` | `cloudflare` sends through Cloudflare Email with `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_EMAIL_TOKEN`; anything else only writes a masked line to the log |
| `PHISHING_SENDER_DOMAINS` | yes for bait e-mails | none | Comma separated lookalike domains ready to send. With sending on, a bait whose domain is not listed is not ready and does not leave |
| `PHISHING_PUBLIC_URL` | no | `BASE_URL` | Address of the bait page at `/public/phishing/:token` |
| `PHISHING_DISPATCH_MINUTES` | no | `5` | How often the e-mail steps of running tracks are scheduled and sent |
| `LEARNING_EMAIL_FROM` | yes for plain e-mail steps | none | Sender address of the plain e-mail steps of a track. Without it a plain step is not ready and the track does not start its e-mails |
| `GUPY_API_TOKEN` | no | none | Bearer token of the Gupy public API, read only (`GET /jobs` and `GET /jobs/{id}/applications`). With it, an admin starts the history import at `POST /api/gupy/import` and a copy that runs the background loops repeats it once a day. The import only reads Gupy and upserts into `gupy_jobs` and `gupy_applications`; of the candidate it keeps the Gupy id, name and e-mail. Without it the import is off and the route answers 503 |
| `SLACK_APP_TOKEN` | yes for requests from Slack | none | App-level token (`xapp-`) with `connections:write`. Colmeia talks to Slack over Socket Mode, so Slack never calls an address of Colmeia. Set it with `SLACK_BOT_TOKEN`, or neither; without both, requests from Slack are off. The app manifest is in `docs/slack-app.md` |
| `SLACK_BOT_TOKEN` | yes for requests from Slack | none | Bot token (`xoxb-`) of the same app, with `chat:write`, `im:history`, `app_mentions:read`, `users:read` and `users:read.email`. With it, Acessos also reads who has a Slack account (`users.list`), read only |
| `SLACK_CLIENT_ID` | yes for personal Slack connections | none | Client id of the Slack app (`docs/slack-app.md`). Set it with `SLACK_CLIENT_SECRET`, or neither; with only one, Colmeia refuses to start. Each person connects their own account at `/auth/slack/connect`, read only. Also needs `SLACK_BOT_TOKEN`, `SESSION_SECRET` and a token key; without any of them the connection is off, `GET /api/slack/connection` answers `available: false` and the connect routes answer 404 |
| `SLACK_CLIENT_SECRET` | yes for personal Slack connections | none | Client secret of the same Slack app. The app must allow the redirect URL `BASE_URL` + `/auth/slack/callback` |
| `SLACK_TOKEN_KEY` | no | `RECRUITING_TOKEN_KEY` | 32 random bytes in base64. Seals the Slack user tokens of the people who connect their account (AES-256-GCM). Without it, `RECRUITING_TOKEN_KEY` is used |
| `SIGNATREE_BASE_URL` | yes for contracts by Signatree | none | HTTPS address of Signatree, without `/v1`. Set it with `SIGNATREE_API_KEY`, or neither; without both, the admission contract step asks the people team to send the contract by hand |
| `SIGNATREE_API_KEY` | yes for contracts by Signatree | none | Service key of Colmeia in Signatree, allowed to create, send and read envelopes |
| `SIGNATREE_ACCESS_CLIENT_ID`, `SIGNATREE_ACCESS_CLIENT_SECRET` | when Signatree sits behind Cloudflare Access | none | Service token for the Access policy of the Signatree API. Set both or neither |
| `SIGNATREE_TEMPLATE_CLT`, `SIGNATREE_TEMPLATE_PJ`, `SIGNATREE_TEMPLATE_INTERNSHIP`, `SIGNATREE_TEMPLATE_TEMPORARY` | no | none | Signatree template per contract type. A type without a template goes by hand. The template reads `name`, `email`, `work_email`, `position`, `team`, `start_date`, `contract_type`, `company`, `company_tax_id` and `salary` |
| `VACATION_SHEET_ID` | yes for the vacation import from Google Sheets | none | Id of the spreadsheet of the vacation tool that Colmeia replaces. Set it with `VACATION_SHEET_SERVICE_ACCOUNT_KEY`. The import reads every tab, read only |
| `VACATION_SHEET_SERVICE_ACCOUNT_KEY` | with `VACATION_SHEET_ID` | none | Service account key (JSON) that the spreadsheet is shared with as a viewer. It needs no domain-wide delegation |
| `VACATION_IMPORT_FILE` | instead of the spreadsheet | none | Path to an exported `.xlsx`, one `.csv`, or a folder with one `.csv` per tab named after the tab. Set this or `VACATION_SHEET_ID`, not both |
| `VACATION_IMPORT_WRITE` | no | `false` | `true` writes what the vacation import reads. Otherwise each run only logs the counts it would write. Times in the sheet without a zone are read in `TIME_ZONE` |
| `VACATION_IMPORT_MINUTES` | no | `60` | Minutes between vacation imports. The first one runs when the service starts |
| `ACCOUNT_READ_MINUTES` | no | `60` | Minutes between account readings for Acessos, at least 5. Every reader is read only: it lists accounts and never changes them. Each copy of the app reads on its own and keeps the last reading in memory |
| `GOOGLE_DIRECTORY_ADMIN` | yes for the Google reader | none | Work e-mail of a Google Workspace admin that `GOOGLE_SERVICE_ACCOUNT_KEY` acts as to list the users. The service account needs the domain-wide delegation scope `https://www.googleapis.com/auth/admin.directory.user.readonly` |
| `GOOGLE_DIRECTORY_CUSTOMER` | no | `my_customer` | Customer of the Google directory to read |
| `GITHUB_READER_ORG` | yes for the GitHub reader | none | GitHub organization whose members Acessos reads |
| `GITHUB_READER_APP_ID`, `GITHUB_READER_PRIVATE_KEY` | with the org | none | GitHub App installed on the organization with the read-only `Members` permission. For the GitHub evidence source it also needs read-only `Pull requests` and `Contents` on all repositories; without them the source shows as not linked. The key may come with `\n` for line breaks |
| `GITHUB_READER_TOKEN` | instead of the app | none | Token with read access to the organization members, used only when the app settings are missing |
| `AWS_IDENTITY_STORE_ID` | yes for the AWS reader | none | Identity store of IAM Identity Center whose users Acessos reads |
| `AWS_IDENTITY_REGION` | no | `AWS_REGION` | Region of IAM Identity Center |
| `AWS_IDENTITY_READ_ROLE_ARN` | when the identity store is in another account | none | Role the app assumes to list the users, with only `identitystore:ListUsers` |
| `ARVORE_API_URL` | yes for the reading platform reader | none | HTTPS base address of the reading platform API, without a trailing slash. Set it with `ARVORE_API_KEY`, or neither. Acessos reads `GET /internal/colmeia/admins`, read only |
| `ARVORE_API_KEY` | with `ARVORE_API_URL` | none | Service key sent in the `x-api-key` header. It only needs to read the list of platform admins |
| `ARVORE_ADMIN_WRITE_KEY` | no, with `ARVORE_API_URL` | none | Service key of its own, sent in the `x-api-key` header, with permission to create and deactivate platform admins. It must differ from `ARVORE_API_KEY`. With it and `ARVORE_API_URL`, Acessos creates the account with `POST /internal/colmeia/admins` and removes it with `POST /internal/colmeia/admins/:userId/deactivate` when the people team marks the task. Without it, the platform stays manual. Finding an account by e-mail on removal uses `ARVORE_API_KEY` when it is set |
| `METABASE_URL` | yes for the Metabase reader | none | HTTPS address of Metabase. Set it with `METABASE_API_KEY`, or neither. Acessos reads `GET /api/user/recipients`, read only, which lists only active users |
| `METABASE_API_KEY` | with `METABASE_URL` | none | Metabase API key of its own group with no data access and no admin, sent in the `x-api-key` header |
| `POSTHOG_HOST` | yes for the PostHog reader | none | HTTPS address of the PostHog instance, with no default. Set it with `POSTHOG_PERSONAL_API_KEY`, or neither. Acessos reads `GET /api/organizations/@current/members/`, read only |
| `POSTHOG_PERSONAL_API_KEY` | with `POSTHOG_HOST` | none | Personal API key (Bearer) with read access to the organization members |
| `SENTRY_ORG` | yes for the Sentry reader | none | Slug of the Sentry organization. Set it with `SENTRY_AUTH_TOKEN`, or neither |
| `SENTRY_AUTH_TOKEN` | with `SENTRY_ORG` | none | Auth token (Bearer) with `member:read`. Pending invites count as not active |
| `SENTRY_URL` | no | `https://sentry.io` | HTTPS address of Sentry, for a regional or self-hosted installation |
| `HUBSPOT_ACCESS_TOKEN` | yes for the HubSpot reader | none | Private app token (Bearer) that can read users (`settings.users.read`). Acessos reads `GET /settings/v3/users/`, read only |
| `CLOUDFLARE_ACCOUNT_ID` | yes for the Cloudflare reader | none | Id of the Cloudflare account whose members Acessos reads. Set it with `CLOUDFLARE_API_TOKEN`, or neither |
| `CLOUDFLARE_API_TOKEN` | with `CLOUDFLARE_ACCOUNT_ID` | none | API token (Bearer) with the read-only `Account Settings` permission. Only members with the `accepted` status count as active |
| `CRM_COLMEIA_URL` | yes for the CRM reader | none | HTTPS base address of the CRM. Set it with `CRM_COLMEIA_KEY`, or neither. Acessos reads `GET /internal/colmeia/users`, read only |
| `CRM_COLMEIA_KEY` | with `CRM_COLMEIA_URL` | none | Service key of the CRM sent in the `x-api-key` header. It only reads the list of people with an account |
| `POLEN_COLMEIA_URL` | yes for the Pólen reader | none | HTTPS base address of Pólen. Set it with `POLEN_COLMEIA_KEY`, or neither. Acessos reads `GET /internal/colmeia/users`, read only |
| `POLEN_COLMEIA_KEY` | with `POLEN_COLMEIA_URL` | none | Service key of Pólen sent in the `x-api-key` header. It only reads the list of people with an account |
| `PROPOLIS_COLMEIA_URL` | yes for the Própolis reader | none | HTTPS base address of Própolis. Set it with `PROPOLIS_COLMEIA_KEY`, or neither. Acessos reads `GET /internal/colmeia/users`, read only |
| `PROPOLIS_COLMEIA_KEY` | with `PROPOLIS_COLMEIA_URL` | none | Service key of Própolis sent in the `x-api-key` header. It reads the list of people with an account and, for the Própolis evidence source, `GET /internal/colmeia/work` with what one person finished in a period |
| `SUPERAUTOR_COLMEIA_URL` | yes for the SuperAutor reader | none | HTTPS base address of SuperAutor. Set it with `SUPERAUTOR_COLMEIA_KEY`, or neither. Acessos reads `GET /internal/colmeia/users`, read only |
| `SUPERAUTOR_COLMEIA_KEY` | with `SUPERAUTOR_COLMEIA_URL` | none | Service key of SuperAutor sent in the `x-api-key` header. It only reads the list of people with an account |
| `INTERNAL_ACCESS_CLIENT_ID` | no | none | Client id of the Cloudflare Access service token of Colmeia. Set it with `INTERNAL_ACCESS_CLIENT_SECRET`. Sent as `cf-access-client-id` to Metabase and the internal users routes, which sit behind Access |
| `INTERNAL_ACCESS_CLIENT_SECRET` | with `INTERNAL_ACCESS_CLIENT_ID` | none | Client secret of that service token, sent as `cf-access-client-secret` |
