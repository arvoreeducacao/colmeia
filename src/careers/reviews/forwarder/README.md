# Glassdoor alert forwarder

Glassdoor emails the employer account when a new review is posted. This Google Apps Script runs in the mailbox that gets those emails and posts each one to Colmeia, which announces it in the people team channel.

## Setup

1. In the Glassdoor employer account, turn on review alerts "as they happen".
2. Signed in as the mailbox that gets the alerts, create a project at script.google.com and paste `glassdoor-forwarder.gs`.
3. In Project Settings, add two script properties:
   - `COLMEIA_REVIEW_INBOUND_URL`: `https://<colmeia host>/public/careers/reviews/inbound`
   - `COLMEIA_REVIEW_INBOUND_TOKEN`: the same value as `CAREERS_REVIEW_INBOUND_TOKEN` on the server
4. Run `installGlassdoorForwarder` once and accept the Gmail and external request permissions.

## How it behaves

- Every 10 minutes it searches Glassdoor mail from the last 7 days without the `colmeia/glassdoor-forwarded` label.
- The search covers every Glassdoor country domain; Colmeia checks the sender again.
- A thread gets the label when Colmeia answers 202 (accepted or not an alert) or 400 (not readable). Any other answer leaves it for the next run.
- Colmeia ignores mail that does not come from a Glassdoor domain, and announces each review once.
