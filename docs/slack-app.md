# Slack app

People ask the people team for things in Slack. Colmeia answers through its own Slack app in Socket Mode: Colmeia opens the connection, so Slack never calls an address of Colmeia and the service can stay behind the VPN.

## What it does today

- A leader writes to the app in a direct message, or mentions it in a channel, asking for an opening.
- The agent sorts the message. An opening request starts the same flow as the web: the agent asks only what is missing, with buttons for the options, and drafts the opening.
- The draft goes to the people team for approval in Colmeia. The thread gets a message when the draft is ready, when the people team asks for changes, when the opening opens and when it closes.
- After the opening opens, a reply in the thread becomes an instruction for its screening and conversation, like the request box on the opening page.
- An offboarding request (from the person or a leader above them) opens the offboarding flow: the agent finds the person among those the writer may ask for, opens the request and reports each stage in the thread. The person a leader asks about hears nothing from Colmeia before the leader's conversation.
- A promotion or change of position, team or leader (from a leader above the person) opens the promotion flow the same way. The person hears nothing from Colmeia before the leader's conversation.
- Whoever a flow request waits for gets a direct message with the step and buttons to approve, send back with a reason, or mark as done. Payroll answers the new salary of a promotion by writing it in that message.
- Other kinds of request (time off, payroll, benefits) get a short answer that sends the person to the people team for now.
- The leader and the leader above get a direct message when someone on the team passes the minimum without a development conversation (30 days until the people team publishes a rubric). Severe conduct found by the AI sends no message to anyone.
- A leader gets a direct message when someone on their team asks for time off, with the dates and a link to the requests of the team (`src/slack/time-off.ts`, called through `TimeModule.onTimeOffRequested`).
- The person is found by the e-mail of their Slack profile. Someone who never signed in to Colmeia gets a link to sign in first.

## Create the app

Create an app from this manifest, install it in the workspace, then set `SLACK_APP_TOKEN` (an app-level token with `connections:write`) and `SLACK_BOT_TOKEN` (see `docs/configuration.md`).

```json
{
  "display_information": { "name": "Colmeia" },
  "features": {
    "app_home": { "messages_tab_enabled": true, "messages_tab_read_only_enabled": false },
    "bot_user": { "display_name": "Colmeia", "always_online": true }
  },
  "oauth_config": {
    "scopes": {
      "bot": [
        "app_mentions:read",
        "channels:history",
        "channels:join",
        "channels:read",
        "chat:write",
        "im:history",
        "users:read",
        "users:read.email"
      ],
      "user": ["channels:history", "channels:read", "im:history", "im:read", "mpim:history", "mpim:read"]
    },
    "redirect_urls": ["https://<your Colmeia address>/auth/slack/callback"]
  },
  "settings": {
    "event_subscriptions": { "bot_events": ["app_mention", "message.im"] },
    "interactivity": { "is_enabled": true },
    "socket_mode_enabled": true,
    "org_deploy_enabled": false,
    "token_rotation_enabled": false
  }
}
```

A Slack app delivers each event to one listener only, so the tokens of this app go to one Colmeia deployment.

## Personal connection

Each person connects their own Slack account. Their token reads their direct and group messages and the public channels they are in, so the climate reading (and the conduct reading, when `CONDUCT_JUDGE=on`) does not need the bot in any channel. It is read only: Colmeia asks for the user scopes `channels:history`, `channels:read`, `im:history`, `im:read`, `mpim:history` and `mpim:read` and never for a write scope or a bot scope. Private channels are never read.

- Set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` (see `docs/configuration.md`) and add the redirect URL `BASE_URL` + `/auth/slack/callback` to the app.
- The person starts at `/auth/slack/connect` while signed in. The sign-in names the workspace of the bot token (`auth.test`, looked up once), so Slack never offers another workspace the browser remembers. Slack sends them back to `/auth/slack/callback`, which accepts the connection only when the Slack e-mail (read with the bot token) is the work e-mail of the signed-in person. Any other account is refused and its token is revoked at once.
- `GET /api/slack/connection` tells the person whether they are connected; `DELETE /api/slack/connection` revokes the token at Slack (`auth.revoke`) and wipes it. The API never returns the token.
- The token is sealed in `slack_connections` and opened only inside the server, by `listConnected()` in `src/slack/connections`.

## Climate reading

The climate reading has two Slack sources, both in `src/pulse/slack-climate.ts`: public channels read every Monday inside the weekly job, and direct messages read each day inside the direct-message pass (`src/slack/direct-conduct`), which reads for conduct only when `CONDUCT_JUDGE=on`.

- Public channels: read with the tokens of the people who connected their Slack, never with the bot, and the bot joins no channel. Each connected person's public channels come from `users.conversations`; each channel is read once, with the token of one member, and when Slack refuses that token the next member is tried (`memberChannelSource`). A person whose connection lacks `channels:read` or `channels:history` is skipped without failing the reading. The people team keeps an exclusion list in Configurações → Agentes ("Canais que não entram no clima", `climate_slack_excluded_channels`), empty by default; the channels on it are never read.
- Direct and group messages: the climate reading never fetches them itself. The direct-message pass (`src/slack/direct-conduct`) reads a conversation only when every participant has connected their Slack, checked on each read, and hands each fully read day to the climate (`onDay`). Only lines written by connected people on that day are handed over. The climate then leaves out every conversation that has a people team member or an admin, a participant who leads another one up the reporting line, or a participant it cannot match to a person, as the Meu Slack page promises (`privateLines`). The remaining lines go through `directDaySource`, the second `SlackMessageSource`, under the same rules, and only the per-team aggregate of the day is stored in `slack_direct_climate`. The weekly reading joins those days with the channel week into one Slack value per team. When the team tree has a single top team with teams below it, that team is the company itself: every source reads it as the company, and the reading never shows it twice. A team whose people and numbers are the same as the team above it is left out of the reading too. When two groups share a team name, the reading names the leader of each.
- The direct messages need two switches in Configurações → Agentes: the climate reading (`climate_signals`) and "Mensagens diretas no clima" (`slack_direct_climate`), which starts on. With either one off, no direct message reaches the climate and the stored days are left out of the weekly value.
- Notice: with `SLACK_CLIMATE_NOTICE=send`, the server sends once, on start, a direct message to every connected person saying that their conversations and public channels feed the team climate themes, with a link to Meu Slack (`sendClimateNotice`). Each person gets it once (`slack_climate_notices`), and a failed send is retried on the next start.
- Messages stay in memory. Names and e-mails are replaced before the model call, themes pass the same guard as the meeting climate, and only the sentiment, themes and author count of groups with 5 authors or more are stored in `slack_climate` and `slack_direct_climate`. No message, channel or per-person value is stored.
- Each week is read once. Slack rate limits are retried with backoff, and each conversation is capped at 400 messages of the window.

## Direct message conduct reading

Colmeia reads the direct messages (one-to-one and group) of each closed local day (`TIME_ZONE`, default `America/Sao_Paulo`) and looks for harassment, threats, discrimination and humiliation. It runs only when the personal connection, the AI gateway and the compliance vault are all configured. The conduct judge reads the day only when `CONDUCT_JUDGE=on` (decision 42, paused until it is calibrated); off, the default, the day is still read for the climate and the chat contact with its feedback, and no case is kept.

- A conversation is read only when every member of it is a connected person, checked on each run. A conversation with a person who is not connected, with a bot or with Slackbot is not read, and a person who disconnects leaves the reading from the next run. A conversation seen by several connected members is read once, with one member's token.
- It is read only: the user tokens call `conversations.list`, `conversations.members`, `conversations.history`, `conversations.replies` and `auth.test`, and never post, react or join. A `429` waits for `Retry-After`.
- With `CONDUCT_JUDGE=on`, the conduct output is a case in the compliance vault, through the same blind-index dedupe as meetings, with source `slack_dm` and external id `<channel id>:<day>`. The case holds the work e-mails of the members, the unix seconds of the flagged messages, the findings of the conduct judge (who, to whom, category, verbatim words, reason) and the transcript of the day. Nothing is shown in the app.
- No message text, summary or per-conversation data is stored elsewhere. The only record is one `agent_actions` row per day (agent `slack_direct_conduct`) with counts, which says the day was read. Each hourly pass reads every day of the last 7 closed local days that is not read yet, oldest first, so a missed day is caught up. A day with a failed conversation is tried again, up to three times. A day that leaves the 7-day window without a successful read is recorded as a failure in that day's row, with no conversation data.
- A thread reply sent on the day is read even when the parent message is from an earlier day (up to 7 days before). The parent enters the reading only as context, marked as from an earlier day, and is never flagged for that day.
- The same conduct judge as the meetings reads each day (decision 35), at the higher effort, only for days that start on or after the launch cutoff (2026-12-18, Brasília); earlier days are never judged, though their contact and climate still count. The server drops every finding whose words are not in the day, whose people are not members, whose target is the speaker or whose line is not one of the day.
