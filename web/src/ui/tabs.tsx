import { Tabs as TabsPrimitive } from 'radix-ui'
import type { ComponentProps } from 'react'
import { useStrip } from './strip.js'

function classes(...names: (string | undefined)[]): string {
  return names.filter(Boolean).join(' ')
}

export function Tabs({ className, ...props }: ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root className={classes('e-tabs-root', className)} {...props} />
}

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  const strip = useStrip<HTMLDivElement>('opened')
  return <TabsPrimitive.List ref={strip} className={classes('e-tabs', className)} {...props} />
}

export function TabsTrigger({
  className,
  count,
  children,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger> & { count?: number }) {
  return (
    <TabsPrimitive.Trigger className={classes('e-tab', className)} {...props}>
      {children}
      {count === undefined ? null : <b className="e-num">{count.toLocaleString('pt-BR')}</b>}
    </TabsPrimitive.Trigger>
  )
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return <TabsPrimitive.Content className={classes('e-tab-panel', className)} {...props} />
}
