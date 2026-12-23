import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import type { AccessModule } from '../access/index.js'
import type { AdmissionModule } from '../admission/index.js'
import { APP_SIGN_IN_PATH } from '../auth/app-credential.js'
import { googleEnabled } from '../auth/google.js'
import { type AuthEnv, requireViewer } from '../auth/middleware.js'
import { authRoutes } from '../auth/routes.js'
import type { SessionStore } from '../auth/sessions.js'
import type { PagesModule } from '../careers/pages/index.js'
import { createClientEventsApi } from '../client-events/api.js'
import type { Config } from '../config.js'
import type { ConversationsModule } from '../conversations/index.js'
import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { DevelopmentModule } from '../development/index.js'
import type { EmployerBrandModule } from '../employer-brand/index.js'
import type { FeedbackModule } from '../feedback/index.js'
import type { FlowsModule } from '../flows/index.js'
import type { GupyModule } from '../gupy/index.js'
import type { InsightsModule } from '../insights/index.js'
import type { JourneyModule } from '../journey/index.js'
import type { LaunchesModule } from '../launches/index.js'
import type { LearningModule } from '../learning/index.js'
import type { ListeningModule } from '../listening/index.js'
import { createMcpRoutes, type OAuthStore } from '../mcp/index.js'
import type { MemoryModule } from '../memory/index.js'
import type { OffboardingModule } from '../offboarding/index.js'
import type { OrgModule } from '../org/module.js'
import type { PastReviewsModule } from '../past-reviews/index.js'
import type { PeopleImportRoutes } from '../people-import/routes.js'
import type { PoliciesModule } from '../policies/index.js'
import { createProfileApi } from '../profile/api.js'
import type { PromotionModule } from '../promotion/index.js'
import type { PulseModule } from '../pulse/index.js'
import type { RecruitingModule } from '../recruiting/index.js'
import type { ReviewsModule } from '../reviews/index.js'
import type { SlackConnectionsModule } from '../slack/connections/index.js'
import type { StandoutModule } from '../standout/index.js'
import { themedPages } from '../theme/page.js'
import type { TimeModule } from '../time/index.js'
import { ownPagesOnly } from './guards.js'
import { mountWeb } from './web.js'

export const themedPaths = ['/public/recruiting/opt-out/*', '/careers', '/careers/*']

const leadingStatuses = new Set<Person['status']>(['onboarding', 'active', 'on_leave'])

export type CareersDeps = {
  page?: Hono | null
  reviewAlerts?: Hono | null
  pages?: PagesModule
}

export type AppDeps = {
  config: Config
  core: CoreStore
  sessions: SessionStore
  recruiting?: RecruitingModule
  flows?: FlowsModule
  admission?: AdmissionModule
  journeys?: JourneyModule
  offboarding?: OffboardingModule
  promotion?: PromotionModule
  org?: OrgModule
  careers?: CareersDeps
  time?: TimeModule
  access?: AccessModule
  photos?: Hono<AuthEnv>
  accessExecutor?: Hono<AuthEnv>
  learning?: LearningModule
  peopleImport?: PeopleImportRoutes
  conversations?: ConversationsModule
  mcp?: { store: OAuthStore }
  reviews?: ReviewsModule
  development?: DevelopmentModule
  pulse?: PulseModule
  listening?: ListeningModule
  memory?: MemoryModule
  insights?: InsightsModule
  gupy?: GupyModule
  pastReviews?: PastReviewsModule
  employerBrand?: Pick<EmployerBrandModule, 'routes'>
  policies?: PoliciesModule
  launches?: LaunchesModule
  standout?: StandoutModule
  feedback?: FeedbackModule
  agentWork?: Hono<AuthEnv>
  slackConnections?: SlackConnectionsModule
  evidenceSources?: Hono<AuthEnv>
  peopleRequests?: Hono<AuthEnv>
  quickLinks?: Hono<AuthEnv>
  positions?: Hono<AuthEnv>
  theme?: { api: Hono<AuthEnv>; publicRoutes: Hono }
  fetch?: typeof fetch
  now?: () => number
}

function apiRoutes({
  core,
  sessions,
  recruiting,
  flows,
  admission,
  journeys,
  offboarding,
  promotion,
  org,
  careers,
  time,
  access,
  photos,
  accessExecutor,
  learning,
  peopleImport,
  conversations,
  reviews,
  development,
  pulse,
  listening,
  memory,
  insights,
  gupy,
  pastReviews,
  employerBrand,
  policies,
  launches,
  standout,
  feedback,
  agentWork,
  slackConnections,
  evidenceSources,
  peopleRequests,
  quickLinks,
  positions,
  theme,
}: AppDeps): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', requireViewer(sessions))
  api.get('/me', async (c) => {
    const viewer = c.get('viewer')
    const [person, integrating, arriving, reports, clock] = await Promise.all([
      core.getPerson(viewer.personId),
      admission ? admission.journey.onJourney(viewer.personId) : false,
      journeys ? journeys.board.onJourney(viewer.personId) : false,
      core.directReports(viewer.personId),
      time ? time.clock.appliesTo(viewer.personId) : false,
    ])
    const leads = reports.some((report) => leadingStatuses.has(report.status))
    return c.json({
      person,
      roles: viewer.roles,
      journey: integrating || arriving,
      leads,
      clock,
      trainingOnly: viewer.trainingOnly === true,
    })
  })
  api.route('/profile', createProfileApi({ source: core }))
  if (recruiting) api.route('/recruiting', recruiting.routes)
  if (flows) api.route('/flows', flows.routes)
  if (admission) api.route('/admission', admission.routes)
  if (journeys) api.route('/journeys', journeys.routes)
  if (offboarding) api.route('/offboarding', offboarding.routes)
  if (promotion) api.route('/promotion', promotion.routes)
  if (org) api.route('/org', org.routes)
  if (careers?.pages) api.route('/careers/pages', careers.pages.routes)
  if (time) api.route('/time', time.routes)
  if (accessExecutor) api.route('/access/executor', accessExecutor)
  if (access) api.route('/access', access.routes)
  if (photos) api.route('/people', photos)
  if (learning) api.route('/learning', learning.routes)
  if (peopleImport) api.route('/people-import', peopleImport)
  if (conversations) api.route('/conversations', conversations.routes)
  if (reviews) api.route('/reviews', reviews.routes)
  if (development) api.route('/development', development.routes)
  if (pulse) api.route('/pulse', pulse.routes)
  if (listening) api.route('/listening', listening.routes)
  if (memory) api.route('/memory', memory.routes)
  if (insights) api.route('/insights', insights.routes)
  if (gupy) api.route('/gupy', gupy.routes)
  if (pastReviews) api.route('/past-reviews', pastReviews.routes)
  if (employerBrand) api.route('/employer-brand', employerBrand.routes)
  if (policies) api.route('/policies', policies.routes)
  if (launches) api.route('/launches', launches.routes)
  if (standout) api.route('/standout', standout.routes)
  if (feedback) api.route('/feedback', feedback.routes)
  if (agentWork) api.route('/agents/work', agentWork)
  if (slackConnections) api.route('/slack', slackConnections.api)
  if (evidenceSources) api.route('/evidence-sources', evidenceSources)
  if (peopleRequests) api.route('/people-requests', peopleRequests)
  if (quickLinks) api.route('/quick-links', quickLinks)
  if (positions) api.route('/positions', positions)
  if (theme) api.route('/theme', theme.api)
  api.route('/client-events', createClientEventsApi())
  return api
}

export function webBuildOf(indexHtml: string): string | null {
  return indexHtml.match(/\/assets\/index-([\w-]+)\.js/)?.[1] ?? null
}

export function createApp(deps?: AppDeps, ready: () => boolean = () => true): Hono {
  const app = new Hono()
  app.get('/healthz', (c) => (ready() ? c.text('ok') : c.text('warming', 503)))
  const webIndex = join(process.cwd(), 'dist/web', 'index.html')
  const build = existsSync(webIndex) ? webBuildOf(readFileSync(webIndex, 'utf8')) : null
  if (build)
    app.use('/api/*', async (c, next) => {
      await next()
      c.header('x-colmeia-build', build)
    })
  if (deps) {
    for (const path of ['/api/*', '/auth/sign-out', APP_SIGN_IN_PATH])
      app.use(path, ownPagesOnly(deps.config.baseUrl))
    if (deps.theme) for (const path of themedPaths) app.use(path, themedPages())
    app.route('/', authRoutes(deps))
    if (deps.slackConnections) app.route('/auth/slack', deps.slackConnections.authRoutes)
    if (deps.recruiting) {
      app.route('/public/recruiting', deps.recruiting.publicRoutes)
      app.route('/hooks', deps.recruiting.hookRoutes)
      app.route('/sandbox/gateway', deps.recruiting.sandboxGateway)
      app.route('/hooks/recruiting/sandbox', deps.recruiting.sandboxGateway)
    }
    if (deps.careers?.pages) app.route('/public/careers/pages', deps.careers.pages.publicRoutes)
    if (deps.careers?.reviewAlerts) app.route('/public/careers/reviews', deps.careers.reviewAlerts)
    if (deps.careers?.page) app.route('/public/careers', deps.careers.page)
    if (deps.learning) app.route('/public/phishing', deps.learning.publicRoutes)
    if (deps.theme) app.route('/public/theme', deps.theme.publicRoutes)
    if (deps.admission) app.route('/public/admission', deps.admission.publicRoutes)
    if (deps.listening) app.route('/public/listening', deps.listening.publicRoutes)
    if (deps.conversations?.hookRoutes) app.route('/hooks/conversations', deps.conversations.hookRoutes)
    const api = apiRoutes(deps)
    const secret = deps.config.sessionSecret
    if (deps.mcp && secret && googleEnabled(deps.config.google))
      app.route(
        '/',
        createMcpRoutes({
          baseUrl: deps.config.baseUrl,
          secret,
          store: deps.mcp.store,
          sessions: {
            viewer: (token) => deps.sessions.viewer(token),
            viewerOf: (personId) => deps.sessions.admittedViewerOf(personId),
          },
          people: deps.core,
          api,
          now: deps.now,
        }),
      )
    app.route('/api', api)
  }
  const candidateRoot = join(process.cwd(), 'dist/candidate')
  if (existsSync(candidateRoot)) {
    const candidatePage = readFileSync(join(candidateRoot, 'index.html'), 'utf8')
    app.use(
      '/public/trial/assets/*',
      serveStatic({
        root: 'dist/candidate',
        rewriteRequestPath: (path) => path.replace(/^\/public\/trial/, ''),
      }),
    )
    app.get('/public/trial/:token', (c) => {
      c.header('referrer-policy', 'no-referrer')
      c.header('cache-control', 'no-store')
      c.header('permissions-policy', 'microphone=(self)')
      return c.html(candidatePage)
    })
  }
  mountWeb(app, join(process.cwd(), 'dist/web'))
  return app
}
