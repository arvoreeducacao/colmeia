import { GoogleLogo } from '@phosphor-icons/react'
import { useEffect } from 'react'
import { useLocation, useSearchParams } from 'react-router'
import { signInHref } from '../session/session-end.js'
import { BrandMark } from '../shell/brand-mark.js'
import { pageTitle } from '../shell/page-header.js'
import { messages, signInErrorMessage } from './messages.js'

export const authErrorParam = 'auth_error'

export function SignInPage() {
  const [params] = useSearchParams()
  const location = useLocation()
  const error = signInErrorMessage(params.get(authErrorParam))
  useEffect(() => {
    document.title = pageTitle(messages.title)
  }, [])
  return (
    <main className="sign-in">
      <div className="sign-in-card e-card">
        <BrandMark />
        <h1 className="e-h1">{messages.title}</h1>
        <p className="e-muted">{messages.text}</p>
        {error ? (
          <p className="sign-in-error" role="alert">
            {error}
          </p>
        ) : null}
        <a className="e-btn e-btn-primary e-btn-lg sign-in-button" href={signInHref(location)}>
          <GoogleLogo weight="bold" aria-hidden="true" />
          {messages.button}
        </a>
      </div>
    </main>
  )
}
