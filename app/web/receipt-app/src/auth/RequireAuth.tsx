import { useEffect, useRef, type ReactNode } from 'react'
import { hasAuthParams, useAuth } from 'react-oidc-context'
import { useLocation } from 'react-router'
import { Button } from '@/components/ui/button'
import { FullPageMessage } from '@/layout/FullPageMessage'
import { isSigningOut } from './cognito'

/** Renders children only for a signed-in user; otherwise starts the hosted-UI sign-in. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const location = useLocation()
  const redirecting = useRef(false)

  const needsSignIn = !auth.isLoading && !auth.isAuthenticated && !auth.error && !hasAuthParams() && !isSigningOut()

  useEffect(() => {
    if (needsSignIn && !redirecting.current) {
      redirecting.current = true
      void auth.signinRedirect({ state: { returnTo: location.pathname + location.search } })
    }
  }, [needsSignIn, auth, location])

  if (auth.error) {
    return (
      <FullPageMessage title="Sign-in failed" detail={auth.error.message}>
        <Button onClick={() => void auth.signinRedirect()}>Try again</Button>
      </FullPageMessage>
    )
  }

  if (isSigningOut()) {
    return <FullPageMessage title="Signing out…" busy />
  }

  if (!auth.isAuthenticated) {
    return <FullPageMessage title="Signing in…" busy />
  }

  return <>{children}</>
}
