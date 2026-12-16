import type { ComponentProps } from 'react'

function classes(...names: (string | undefined)[]): string {
  return names.filter(Boolean).join(' ')
}

export function Card({ className, ...props }: ComponentProps<'section'>) {
  return <section className={classes('e-card', className)} {...props} />
}

export function CardHeader({ className, ...props }: ComponentProps<'header'>) {
  return <header className={classes('e-card-header', className)} {...props} />
}

export function CardTitle({ className, ...props }: ComponentProps<'h2'>) {
  return <h2 className={classes('e-card-title', className)} {...props} />
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={classes('e-card-description', className)} {...props} />
}

export function CardAction({ className, ...props }: ComponentProps<'div'>) {
  return <div className={classes('e-card-action', className)} {...props} />
}

export function CardContent({ className, ...props }: ComponentProps<'div'>) {
  return <div className={classes('e-card-content', className)} {...props} />
}

export function CardFooter({ className, ...props }: ComponentProps<'footer'>) {
  return <footer className={classes('e-card-footer', className)} {...props} />
}
