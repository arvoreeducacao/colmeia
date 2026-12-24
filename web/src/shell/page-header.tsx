import { type ReactNode, useContext, useEffect } from 'react'
import { Link, useLocation } from 'react-router'
import { useStrip } from '../ui/strip.js'
import { messages } from './messages.js'
import { type Nav, pageTabs, tabLabel } from './nav.js'
import { NavContext } from './nav-context.js'
import { NavCount, useNavCounts } from './nav-counts.js'

export function pageTitle(title: string): string {
  return `${title} · ${messages.brand}`
}

function TabsOrTitle({ nav, title, children }: { nav: Nav; title: string; children: ReactNode }) {
  const { pathname } = useLocation()
  const counts = useNavCounts()
  const tabs = pageTabs(nav, pathname)
  const strip = useStrip<HTMLElement>(pathname)
  if (!tabs) return children
  return (
    <>
      <h1 className="e-visually-hidden">{title}</h1>
      <nav ref={strip} className="e-top-tabs" aria-label={tabs.label}>
        {tabs.items.map((item) => (
          <Link key={item.slot} to={item.to} aria-current={item.to === pathname ? 'page' : undefined}>
            {tabLabel(item)}
            <NavCount count={counts[item.slot] ?? 0} strong={item.strongBadge} />
          </Link>
        ))}
      </nav>
    </>
  )
}

export function PageTitle({ title, children }: { title: string; children: ReactNode }) {
  const nav = useContext(NavContext)
  if (!nav) return children
  return (
    <TabsOrTitle nav={nav} title={title}>
      {children}
    </TabsOrTitle>
  )
}

export function PageHeader({
  title,
  meta,
  actions,
  tools,
}: {
  title: string
  meta?: ReactNode
  actions?: ReactNode
  tools?: ReactNode
}) {
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
  return (
    <>
      <header className="e-top">
        <PageTitle title={title}>
          <h1>{title}</h1>
        </PageTitle>
        {meta ? <p className="e-top-meta">{meta}</p> : null}
        {actions ? <div className="e-top-actions">{actions}</div> : null}
      </header>
      {tools ? <div className="e-tools">{tools}</div> : null}
    </>
  )
}
