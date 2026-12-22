# Glassdoor alert forwarder

Glassdoor emails the employer account when a new review is posted. This Google Apps Script runs in the mailbox that gets those emails and posts each one to Colmeia, which announces it in the people team channel.

## Setup

No shared key: the script proves who it is with the Google identity token of the mailbox, and Colmeia checks the signature, the mailbox and the script.

1. In the Glassdoor employer account, turn on review alerts "as they happen".
2. Signed in as the mailbox that gets the alerts, create a project at script.google.com. Paste `glassdoor-forwarder.gs`, show the manifest in Project Settings and paste `appsscript.json` over it.
3. In Project Settings, add the script property `COLMEIA_REVIEW_INBOUND_URL`: `https://<colmeia host>/public/careers/reviews/inbound`.
4. Run `showScriptIdentity`, accept the permissions and copy the mailbox and the script code from the log. On the server, set `CAREERS_REVIEW_SENDER_EMAIL` to the mailbox and `CAREERS_REVIEW_SENDER_CLIENT_ID` to the code. Neither is a secret.
5. Run `testColmeiaConnection`. It sends an empty request, which creates no review, and the log says "Conexão pronta."
6. Run `installGlassdoorForwarder` once.

## How it behaves

- Every 10 minutes it searches Glassdoor mail from the last 7 days without the `colmeia/glassdoor-forwarded` label.
- The search covers every Glassdoor country domain; Colmeia checks the sender again.
- A thread gets the label when Colmeia answers 202 (accepted or not an alert) or 400 (not readable). Any other answer leaves it for the next run.
- Colmeia ignores mail that does not come from a Glassdoor domain, and announces each review once.
