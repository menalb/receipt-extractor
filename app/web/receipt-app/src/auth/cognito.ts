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
