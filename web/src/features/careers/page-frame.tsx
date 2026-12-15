import { useEffect } from 'react'

export const frameSandbox = 'allow-top-navigation-by-user-activation'

export function PageFrame({
  document,
  title,
  className,
}: {
  document: string
  title: string
  className?: string
}) {
  return (
    <iframe
      className={className}
      title={title}
      sandbox={frameSandbox}
      referrerPolicy="no-referrer"
      srcDoc={document}
    />
  )
}

export function CustomPublicPage({ document, title }: { document: string; title: string }) {
  useEffect(() => {
    window.document.title = title
  }, [title])
  return <PageFrame className="cp-custom-frame" document={document} title={title} />
}
