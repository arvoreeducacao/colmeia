import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono } from 'hono'
import type { AccessModule } from '../access/index.js'
import type { AdmissionModule } from '../admission/index.js'
import { googleEnabled } from '../auth/google.js'
import { type AuthEnv, requireViewer } from '../auth/middleware.js'
import { authRoutes } from '../auth/routes.js'
import type { SessionStore } from '../auth/sessions.js'
import type { PagesModule } from '../careers/pages/index.js'
import type { Config } from '../config.js'
import type { ConversationsModule } from '../conversations/index.js'
import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { DevelopmentModule } from '../development/index.js'
import type { FeedbackModule } from '../feedback/index.js'
import type { FlowsModule } from '../flows/index.js'
import type { InsightsModule } from '../insights/index.js'
import type { LaunchesModule } from '../launches/index.js'
import type { LearningModule } from '../learning/index.js'
import type { ListeningModule } from '../listening/index.js'
import { createMcpRoutes, type OAuthStore } from '../mcp/index.js'
import type { OffboardingModule } from '../offboarding/index.js'
import type { OrgModule } from '../org/module.js'
import type { PeopleImportRoutes } from '../people-import/routes.js'
import type { PoliciesModule } from '../policies/index.js'
import { createProfileApi } from '../profile/api.js'
import type { PromotionModule } from '../promotion/index.js'
import type { PulseModule } from '../pulse/index.js'
import type { RecruitingModule } from '../recruiting/index.js'
import type { ReviewsModule } from '../reviews/index.js'
import type { TimeModule } from '../time/index.js'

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
  offboarding?: OffboardingModule
  promotion?: PromotionModule
  org?: OrgModule
  careers?: CareersDeps
  time?: TimeModule
  access?: AccessModule
  learning?: LearningModule
  peopleImport?: PeopleImportRoutes
  conversations?: ConversationsModule
  mcp?: { store: OAuthStore }
  reviews?: ReviewsModule
  development?: DevelopmentModule
  pulse?: PulseModule
  listening?: ListeningModule
  insights?: InsightsModule
  policies?: PoliciesModule
  launches?: LaunchesModule
  feedback?: FeedbackModule
  agentWork?: Hono<AuthEnv>
  fetch?: typeof fetch
  now?: () => number
}

function apiRoutes({
  core,
  sessions,
  recruiting,
  flows,
  admission,
  offboarding,
  promotion,
  org,
  careers,
  time,
  access,
  learning,
  peopleImport,
  conversations,
  reviews,
  development,
  pulse,
  listening,
  insights,
  policies,
  launches,
  feedback,
  agentWork,
}: AppDeps): Hono<AuthEnv> {
  const api = new Hono<AuthEnv>()
  api.use('*', requireViewer(sessions))
  api.get('/me', async (c) => {
    const viewer = c.get('viewer')
    const [person, journey, reports] = await Promise.all([
      core.getPerson(viewer.personId),
      admission ? admission.journey.onJourney(viewer.personId) : false,
      core.directReports(viewer.personId),
    ])
    const leads = reports.some((report) => leadingStatuses.has(report.status))
    return c.json({ person, roles: viewer.roles, journey, leads })
  })
  api.route('/profile', createProfileApi({ source: core }))
  if (recruiting) api.route('/recruiting', recruiting.routes)
  if (flows) api.route('/flows', flows.routes)
  if (admission) api.route('/admission', admission.routes)
  if (offboarding) api.route('/offboarding', offboarding.routes)
  if (promotion) api.route('/promotion', promotion.routes)
  if (org) api.route('/org', org.routes)
  if (careers?.pages) api.route('/careers/pages', careers.pages.routes)
  if (time) api.route('/time', time.routes)
  if (access) api.route('/access', access.routes)
  if (learning) api.route('/learning', learning.routes)
  if (peopleImport) api.route('/people-import', peopleImport)
  if (conversations) api.route('/conversations', conversations.routes)
  if (reviews) api.route('/reviews', reviews.routes)
  if (development) api.route('/development', development.routes)
  if (pulse) api.route('/pulse', pulse.routes)
  if (listening) api.route('/listening', listening.routes)
  if (insights) api.route('/insights', insights.routes)
  if (policies) api.route('/policies', policies.routes)
  if (launches) api.route('/launches', launches.routes)
  if (feedback) api.route('/feedback', feedback.routes)
  if (agentWork) api.route('/agents/work', agentWork)
  return api
}

export function createApp(deps?: AppDeps): Hono {
  const app = new Hono()
  app.get('/healthz', (c) => c.text('ok'))
  if (deps) {
    app.route('/', authRoutes(deps))
    if (deps.recruiting) {
      app.route('/public/recruiting', deps.recruiting.publicRoutes)
      app.route('/hooks', deps.recruiting.hookRoutes)
      app.route('/sandbox/gateway', deps.recruiting.sandboxGateway)
      app.route('/hooks/recruiting/sandbox', deps.recruiting.sandboxGateway)
    }
    if (deps.careers?.pages) app.route('/public/careers/pages', deps.careers.pages.publicRoutes)
    if (deps.careers?.page) app.route('/public/careers', deps.careers.page)
    if (deps.careers?.reviewAlerts) app.route('/hooks/careers/reviews', deps.careers.reviewAlerts)
    if (deps.learning) app.route('/public/phishing', deps.learning.publicRoutes)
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
          sessions: deps.sessions,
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
  const webRoot = join(process.cwd(), 'dist/web')
  if (existsSync(webRoot)) {
    app.use('/assets/*', serveStatic({ root: 'dist/web' }))
    const index = readFileSync(join(webRoot, 'index.html'), 'utf8')
    app.get('*', (c) => {
      const path = c.req.path
      if (
        ['/api', '/auth', '/mcp', '/oauth', '/.well-known', '/public', '/hooks', '/assets'].some(
          (prefix) => path === prefix || path.startsWith(`${prefix}/`),
        )
      ) {
        c.header('cache-control', 'no-store')
        return c.json({ error: 'not_found' }, 404)
      }
      c.header('cache-control', 'no-cache')
      return c.html(index)
    })
  }
  return app
}
