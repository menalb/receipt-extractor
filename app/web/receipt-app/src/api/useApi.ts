import { useMemo } from 'react'
import { useAuth } from 'react-oidc-context'
import { createApiClient } from './client'

/** An API client bound to the current id_token (rebuilt when the token is renewed). */
export function useApi() {
  const token = useAuth().user?.id_token
  return useMemo(() => createApiClient(() => token), [token])
}

export function useIdToken() {
  return useAuth().user?.id_token
}
