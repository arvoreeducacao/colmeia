import { Plant } from '@phosphor-icons/react'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { messages as shellMessages } from '../../shell/messages.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { ModelHead } from '../../ui/model-head.js'
import { ResourceView } from '../../ui/resource-view.js'
import { loadMine, type Plan } from './api.js'
import { developmentMessages } from './messages.js'
import { PlanView } from './plan-view.js'

const text = developmentMessages.mine

function MinePlans({ plans }: { plans: Plan[] }) {
  const [shown, setShown] = useState(plans)
  if (shown.length === 0) return <EmptyState icon={Plant} title={text.empty.title} text={text.empty.text} />
  return (
    <>
      {shown.map((plan) => (
        <PlanView
          key={plan.id}
          plan={plan}
          self
          onChanged={(next) =>
            setShown(shown.map((candidate) => (candidate.id === next.id ? next : candidate)))
          }
        />
      ))}
    </>
  )
}

export function MyPlanPage() {
  const resource = useResource(loadMine)
  return (
    <>
      <PageHeader title={text.title} />
      <div className="e-body dv-page">
        <ModelHead eyebrow={shellMessages.modes.me} title={text.title} summary={text.help} />
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="groups"
          heading="avatar"
          rows={2}
          error={developmentMessages.failure}
        >
          {(plans) => <MinePlans plans={plans} />}
        </ResourceView>
      </div>
    </>
  )
}
