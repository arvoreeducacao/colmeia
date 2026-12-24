import { CaretRight, MagnifyingGlass } from '@phosphor-icons/react'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { isMissing, OutsideTeam, useViewScope } from '../../app/team-scope.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { useArrival } from '../../ui/ai-building.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ResourceView } from '../../ui/resource-view.js'
import { useReloadable } from '../time/use-reloadable.js'
import { loadPlan, type Plan, plansBase } from './api.js'
import { developmentMessages } from './messages.js'
import { PlanView } from './plan-view.js'

const text = developmentMessages.plan

export function PlanPage() {
  const { planId = '' } = useParams()
  return <PlanScreen key={planId} planId={planId} />
}

function PlanScreen({ planId }: { planId: string }) {
  const session = useSession()
  const scope = useViewScope()
  const [drafting, setDrafting] = useState(false)
  const { resource } = useReloadable(() => loadPlan(planId, scope), drafting ? 10_000 : undefined)
  const [changed, setChanged] = useState<Plan | null>(null)
  const loadedStatus = resource.status === 'ready' ? resource.data.status : null
  useEffect(() => {
    setDrafting(loadedStatus === 'drafting')
  }, [loadedStatus])
  const arrived = useArrival(drafting)
  const crumb = session.roles.includes('people_team')
    ? developmentMessages.list.title
    : developmentMessages.list.leaderTitle
  const name = resource.status === 'ready' ? (resource.data.person?.name ?? null) : null
  useEffect(() => {
    document.title = pageTitle(name ?? crumb)
  }, [name, crumb])
  return (
    <>
      <header className="e-top">
        <nav aria-label={crumb} className="pp-crumb">
          <Link className="pp-crumb-link" to={plansBase(scope)}>
            {crumb}
          </Link>
          {name ? (
            <>
              <CaretRight aria-hidden="true" />
              <span aria-current="page">{name}</span>
            </>
          ) : null}
        </nav>
      </header>
      <div className="e-body dv-page">
        {isMissing(resource) ? (
          <OutsideTeam
            follows={(viewer) => scope === 'team' && viewer.roles.includes('people_team')}
            to={`${plansBase('all')}/plans/${encodeURIComponent(planId)}`}
          >
            <EmptyState
              icon={MagnifyingGlass}
              {...text.missing}
              action={<ButtonLink to={plansBase(scope)}>{text.backToPlans}</ButtonLink>}
            />
          </OutsideTeam>
        ) : (
          <ResourceView
            resource={resource}
            loading={text.loading}
            shape="groups"
            heading="avatar"
            error={developmentMessages.failure}
          >
            {(loaded) => {
              const plan = changed && changed.id === loaded.id ? changed : loaded
              return (
                <div className={arrived ? 'e-ai-arrive' : undefined}>
                  <PlanView key={plan.id} plan={plan} onChanged={setChanged} />
                </div>
              )
            }}
          </ResourceView>
        )}
      </div>
    </>
  )
}
