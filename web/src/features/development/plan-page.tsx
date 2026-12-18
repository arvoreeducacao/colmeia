import { CaretRight } from '@phosphor-icons/react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import { useViewScope } from '../../app/team-scope.js'
import { useSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadPlan, type Plan, plansBase } from './api.js'
import { developmentMessages } from './messages.js'
import { PlanView } from './plan-view.js'

const text = developmentMessages.plan

export function PlanPage() {
  const { planId = '' } = useParams()
  const session = useSession()
  const scope = useViewScope()
  const load = useCallback((signal: AbortSignal) => loadPlan(planId)(signal), [planId])
  const resource = useResource(load)
  const [changed, setChanged] = useState<Plan | null>(null)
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
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="detail"
          error={developmentMessages.failure}
        >
          {(loaded) => {
            const plan = changed && changed.id === loaded.id ? changed : loaded
            return <PlanView key={plan.id} plan={plan} onChanged={setChanged} />
          }}
        </ResourceView>
      </div>
    </>
  )
}
