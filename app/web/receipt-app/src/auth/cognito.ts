import { config } from '@/config'

export const CALLBACK_PATH = '/auth/callback'

/** Cognito has no OIDC end_session_endpoint: log out through the hosted UI's /logout instead. */
export function cognitoLogoutUrl() {
  const params = new URLSearchParams({
    client_id: config.cognito.clientId,
    logout_uri: `${window.location.origin}/`,
  })
  return `${config.cognito.domain}/logout?${params}`
}

let signingOut = false

/** True once sign-out has started: the page is leaving for Cognito, so don't start a new sign-in. */
export function isSigningOut() {
  return signingOut
}

/**
 * Clear the local session, then end the hosted-UI session. The flag must be set first: removing
 * the user re-renders RequireAuth as signed out, and its sign-in redirect would otherwise win the
 * race against the logout navigation (and the still-live Cognito session would sign us straight back in).
 */
export async function signOut(removeUser: () => Promise<void>) {
  signingOut = true
  await removeUser()
  window.location.assign(cognitoLogoutUrl())
}
