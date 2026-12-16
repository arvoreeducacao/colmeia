# MCP

Company assistants (Claude, the company agent platform, any MCP client) reach Colmeia through MCP, as decision 12 says: Colmeia has no agent screen of its own. The server lives in `src/mcp` and answers at `/mcp` on the Colmeia address, behind the same network rules as `/api`.

## Connecting

Each person connects their own assistant. With Claude Code:

```sh
claude mcp add --transport http colmeia https://<colmeia address>/mcp
```

Then run `/mcp` in Claude Code, choose `colmeia` and sign in. The browser opens the Colmeia Google sign-in, then a consent page that names the assistant and where it returns. After the person allows it, the assistant works as that person.

Other clients follow the same steps: they find the authorization server through `/.well-known/oauth-protected-resource/mcp`, register with dynamic client registration and sign in with the authorization code flow and PKCE.

## How a call acts

- Every call acts as the signed-in person, with the roles they have now. Someone offboarded loses access on the next call.
- A tool calls the same `/api` routes as the web, inside the process, so the same role checks and the same `canRead` policy decide. A route that answers `forbidden` on the web answers `forbidden` to the assistant.
- `get_my_profile` reads protected fields through `readField` only when the person asks for them by name, and every read is written to the read audit with the purpose `mcp:get_my_profile`.
- The server logs one line per call: the tool, the person id and the outcome, never values.

## Tokens

Colmeia is the authorization server. It delegates the sign-in to the Google sign-in of the web app.

| Grant | Lifetime | Notes |
|---|---|---|
| Authorization code | 5 minutes | Single use, bound to the client, the redirect address and the PKCE challenge (S256 only) |
| Access token | 1 hour | Bearer token for `/mcp` only; the web routes do not take it |
| Refresh token | 30 days | Rotated on every use |

Clients register themselves; redirect addresses must be `https` or a loopback address. Tokens are stored as hashes in `mcp_grants`. `POST /oauth/revoke` revokes a token.

## Tools

| Tool | Who | What it does |
|---|---|---|
| `get_my_profile` | everyone | The person, position, team, leader, direct reports, roles and, on request, protected fields |
| `get_my_time_off` | everyone | Time off requests and vacation periods of the person |
| `request_time_off` | everyone | Asks for vacation or a day off |
| `cancel_time_off_request` | everyone | Cancels a pending request |
| `list_openings` | people team, leaders | Openings with their funnel |
| `get_opening` | people team, leaders | One opening as its screen shows it |
| `request_opening` | people team, leaders | Asks for an opening in plain words, like the Slack app |
| `answer_opening_questions` | people team, leaders | Answers the questions Colmeia asked about a request |
| `list_applications` | people team, leaders | The applications of an opening |
| `get_careers_page_format` | everyone | The format in `docs/careers-pages.md` |
| `list_careers_pages` | people team | The careers pages with their versions |
| `get_careers_page` | people team | One page with the HTML and CSS of a version |
| `save_careers_page_version` | people team | Saves HTML and CSS as a new version |
| `preview_careers_page` | people team | Renders a version, or unsaved HTML and CSS, with sample data |
| `publish_careers_page` | people team | Publishes a version |
