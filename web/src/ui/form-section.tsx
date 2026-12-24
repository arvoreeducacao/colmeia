import { type ReactNode, useId } from 'react'

export function FormSection({
  title,
  text,
  level = 3,
  children,
}: {
  title: ReactNode
  text?: ReactNode
  level?: 2 | 3
  children: ReactNode
}) {
  const id = useId()
  const Heading = level === 2 ? 'h2' : 'h3'
  return (
    <section className="e-form-section" aria-labelledby={id}>
      <div className="e-form-section-about">
        <Heading id={id}>{title}</Heading>
        {text ? <p>{text}</p> : null}
      </div>
      <div className="e-form-section-fields">{children}</div>
    </section>
  )
}
