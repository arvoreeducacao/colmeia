import { Plant } from '@phosphor-icons/react'
import { useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { PageHeader } from '../../shell/page-header.js'
import { EmptyState } from '../../ui/empty-state.js'
import { HelpTip } from '../../ui/help-tip.js'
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
      <PageHeader title={text.title} meta={<HelpTip label={text.title} text={text.help} side="below" />} />
      <div className="e-body dv-page">
        <ResourceView
          resource={resource}
          loading={text.loading}
          shape="detail"
          error={developmentMessages.failure}
        >
          {(plans) => <MinePlans plans={plans} />}
        </ResourceView>
      </div>
    </>
  )
}
