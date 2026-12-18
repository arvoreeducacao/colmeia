import { formatCalendarDate, interpolate } from '../../i18n/format.js'
import { NoticeBar } from '../../shell/notice-bar.js'
import { ButtonLink } from '../../ui/button.js'
import { StatusDot } from '../../ui/status-dot.js'
import type { SelfReview } from './performance-api.js'
import { performanceMessages } from './performance-messages.js'
import { usePendingSelfReviews } from './self-review-pending.js'

const text = performanceMessages.selfNotice

export function selfReviewNoticeText(pending: readonly SelfReview[]): string {
  const [first] = pending
  if (!first) return ''
  if (pending.length > 1) return interpolate(text.other, { count: pending.length })
  return interpolate(text.one, {
    cycle: first.cycle.name,
    date: formatCalendarDate(first.cycle.signBy),
  })
}

export function SelfReviewNoticeView({ pending }: { pending: readonly SelfReview[] }) {
  if (pending.length === 0) return null
  return (
    <NoticeBar>
      <span className="app-notice-text">
        <StatusDot status="warn" />
        {selfReviewNoticeText(pending)}
      </span>
      <ButtonLink variant="primary" size="sm" to="/me/reviews">
        {text.action}
      </ButtonLink>
    </NoticeBar>
  )
}

export function SelfReviewNotice() {
  const pending = usePendingSelfReviews()
  return pending ? <SelfReviewNoticeView pending={pending} /> : null
}
