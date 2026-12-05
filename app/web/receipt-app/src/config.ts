// Runtime settings come from Vite env vars (.env.local locally, Amplify environment variables when
// deployed). They end up in the public bundle, but are still never committed to the repo.
function required(name: keyof ImportMetaEnv): string {
  const value = import.meta.env[name]
  if (!value) {
    throw new Error(`Missing ${name}: copy .env.example to .env.local and fill it in`)
  }
  return value.replace(/\/+$/, '')
}

export const config = {
  cognito: {
    authority: required('VITE_COGNITO_AUTHORITY'),
    clientId: required('VITE_COGNITO_CLIENT_ID'),
    domain: required('VITE_COGNITO_DOMAIN'),
  },
  apiUrl: required('VITE_API_URL'),
  wsUrl: required('VITE_WS_URL'),
} as const
