# Web

React with Vite. The shell (menu, page header, sign-in) follows the approved screens; each module adds its pages in its own folder.

## Add a module

1. Create `web/src/features/<module>/feature.tsx` and export `feature`:

```tsx
import type { Feature } from '../../app/feature.js'
import { OrgChartPage } from './org-chart-page.js'

export const feature: Feature = {
  id: 'org',
  routes: [{ path: 'org-chart', element: <OrgChartPage /> }],
  nav: [{ slot: 'org_chart', to: '/org-chart' }],
}
```

2. That is all. The shell finds every `features/*/feature.tsx`, mounts the routes inside the layout and puts each nav entry in its place in the menu.

- `slot` is one of the menu places in `web/src/shell/nav.ts`. The slot gives the label, the icon, the group and the order, so the menu always matches the screens. Only slots that a module fills appear.
- `visible(session)` hides an entry from some viewers, for example `Meu time` only for people who lead someone.
- `useBadge()` is a hook that returns the count next to the entry.
- A route path is relative and in English: `org-chart`, `people/:personId`, `me/time-off`.
- `publicRoutes` are pages anyone can open, signed in or not, such as the careers page. They render outside the layout, with no menu, so their path is absolute: `/careers`, `/careers/:slug`. They must not call `/api`, which needs a signed-in viewer.

## Pages

- Start a page with `PageHeader` (`web/src/shell/page-header.tsx`): it renders the top bar and sets the document title.
- Put the content in `<div className="e-body">`.
- Base components live in `web/src/ui`. Choices in forms use `Select`, `DatePicker`, `DateRangePicker`, `Checkbox` and `RadioGroup` from there, never the native controls (see `web/AGENTS.md`). The classes from the screens (`e-card`, `e-kpis`, `e-tbl`, `e-who`, `e-chip`, `e-dot`) are global, in `web/src/styles/colmeia.css`.
- Read the viewer with `useSession()`. Load data with `fetchJson(path, schema)` inside `useResource`.

## Text

Text people read is Brazilian Portuguese and lives in a `messages.ts` next to the code that shows it. Use `plural` from `web/src/i18n/format.ts` for counts; it has a zero form.

## Tests

`*.test.ts(x)` under `web/src` run with `pnpm test`. Render a page with `renderSignedIn(path, session, features)` from `web/src/app/test-render.tsx` and assert on the markup. Render a public page with `renderSignedOut(path, features)`.

## Session

The web reads the viewer from `GET /api/me` (`{ person, roles }`), signs in through `GET /auth/google/start` and signs out with `POST /auth/sign-out`. A refused sign-in comes back as `?auth_error=<code>` and the sign-in page explains it. When the dev server cannot reach the API, it falls back to an invented person (`web/src/session/fixture-session.ts`); a production build never does.

## Example data

Recruiting (`/openings`, `/assessments`) and the careers pages can run on invented data, marked on screen as example data. A production build reads the real API; the dev server shows example data. Two variables change that:

| Variable | `live` | `example` | not set |
|---|---|---|---|
| `VITE_RECRUITING_API` | `/api/recruiting` | example data | API in a build, example data in dev |
| `VITE_CAREERS_API` | `/public/careers` | example data | API in a build, example data in dev |

Run `VITE_RECRUITING_API=live pnpm dev` to check the screens against a local server.
