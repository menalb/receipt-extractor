import type { ReactNode } from 'react'
import { WebStorageStateStore, type User } from 'oidc-client-ts'
import { AuthProvider as OidcProvider } from 'react-oidc-context'
import { useNavigate } from 'react-router'
import { config } from '@/config'
import { CALLBACK_PATH } from './cognito'

interface ReturnState {
  returnTo?: string
}

/**
 * Cognito hosted UI sign-in with the authorization code flow + PKCE (oidc-client-ts does PKCE by
 * default). Tokens live in sessionStorage, like the Blazor app; the refresh token renews them.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()

  return (
    <OidcProvider
      authority={config.cognito.authority}
      client_id={config.cognito.clientId}
      redirect_uri={`${window.location.origin}${CALLBACK_PATH}`}
      response_type="code"
      scope="openid email profile"
      automaticSilentRenew
      userStore={new WebStorageStateStore({ store: window.sessionStorage })}
      onSigninCallback={(user: User | undefined) => {
        const returnTo = (user?.state as ReturnState | undefined)?.returnTo
        navigate(returnTo && returnTo.startsWith('/') ? returnTo : '/', { replace: true })
      }}
    >
      {children}
    </OidcProvider>
  )
}
