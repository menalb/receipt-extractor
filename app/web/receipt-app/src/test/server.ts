import { setupServer } from 'msw/node'

export const API = 'https://api.test/v1'
export const server = setupServer()
