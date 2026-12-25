import { randomBytes, timingSafeEqual } from 'node:crypto'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { google } from 'googleapis'
import type { GoogleAuthState } from '@shared/types'
import { assertAllowedExternalUrl, assertLoopbackTestEndpoint } from '../security/url-validation'
import {
  hydrateGoogleAuth,
  readGoogleSecrets,
  saveGoogleSecrets,
  stripGoogleSecrets
} from './secret-store'

const DEFAULT_CALLBACK_PORT = 34567
const DEFAULT_OAUTH_TIMEOUT_MS = 5 * 60 * 1000
const CALLBACK_PATH = '/oauth2callback'

export const GOOGLE_AUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/userinfo.email'
] as const

export interface GoogleEndpointsConfig {
  oauth2AuthBaseUrl?: string
  oauth2TokenUrl?: string
  apiRootUrl?: string
}

export interface ConnectGoogleAccountOptions {
  callbackPort?: number
  timeoutMs?: number
  endpoints?: GoogleEndpointsConfig
  openAuthUrl?: (authUrl: string) => Promise<void> | void
}

function buildRedirectUri(port: number): string {
  return `http://127.0.0.1:${port}${CALLBACK_PATH}`
}

function resolveValidatedEndpoints(endpoints?: GoogleEndpointsConfig): GoogleEndpointsConfig | undefined {
  if (!endpoints) {
    return undefined
  }

  return {
    oauth2AuthBaseUrl: endpoints.oauth2AuthBaseUrl
      ? assertLoopbackTestEndpoint(endpoints.oauth2AuthBaseUrl, 'oauth2AuthBaseUrl')
      : undefined,
    oauth2TokenUrl: endpoints.oauth2TokenUrl
      ? assertLoopbackTestEndpoint(endpoints.oauth2TokenUrl, 'oauth2TokenUrl')
      : undefined,
    apiRootUrl: endpoints.apiRootUrl
      ? assertLoopbackTestEndpoint(endpoints.apiRootUrl, 'apiRootUrl')
      : undefined
  }
}

export function buildOAuthClient(
  clientId: string,
  clientSecret?: string,
  options: { redirectUri?: string; endpoints?: GoogleEndpointsConfig } = {}
): InstanceType<typeof google.auth.OAuth2> {
  const redirectUri = options.redirectUri ?? buildRedirectUri(DEFAULT_CALLBACK_PORT)
  const validatedEndpoints = resolveValidatedEndpoints(options.endpoints)

  return new google.auth.OAuth2({
    clientId,
    clientSecret: clientSecret ?? '',
    redirectUri,
    endpoints:
      validatedEndpoints?.oauth2AuthBaseUrl || validatedEndpoints?.oauth2TokenUrl
        ? {
            oauth2AuthBaseUrl: validatedEndpoints.oauth2AuthBaseUrl,
            oauth2TokenUrl: validatedEndpoints.oauth2TokenUrl
          }
        : undefined
  })
}

export async function buildConnectedOAuthClient(
  storagePath: string,
  authState: GoogleAuthState,
  options: { endpoints?: GoogleEndpointsConfig } = {}
): Promise<InstanceType<typeof google.auth.OAuth2>> {
  if (!authState.clientId) {
    throw new Error('Google OAuth client is not configured')
  }

  const hydrated = await hydrateGoogleAuth(storagePath, authState)
  const oauthClient = buildOAuthClient(authState.clientId, hydrated.clientSecret, {
    endpoints: options.endpoints
  })

  oauthClient.setCredentials({
    access_token: hydrated.accessToken,
    refresh_token: hydrated.refreshToken,
    expiry_date: hydrated.expiryDate
  })

  oauthClient.on('tokens', (tokens) => {
    void saveGoogleSecrets(storagePath, {
      accessToken: tokens.access_token ?? undefined,
      refreshToken: tokens.refresh_token ?? undefined,
      expiryDate: tokens.expiry_date ?? undefined
    }).catch((error) => {
      console.error('Failed to persist refreshed Google OAuth tokens', error)
    })
  })

  return oauthClient
}

export async function connectGoogleAccount(
  storagePath: string,
  input: {
    clientId: string
    clientSecret?: string
  },
  options: ConnectGoogleAccountOptions = {}
): Promise<GoogleAuthState> {
  const validatedEndpoints = resolveValidatedEndpoints(options.endpoints)
  const existingSecrets = await readGoogleSecrets(storagePath)
  const effectiveClientSecret = input.clientSecret?.trim() || existingSecrets.clientSecret || undefined
  const expectedState = randomBytes(32).toString('hex')

  const { code, redirectUri } = await waitForOAuthCode({
    callbackPort: options.callbackPort ?? DEFAULT_CALLBACK_PORT,
    timeoutMs: options.timeoutMs ?? DEFAULT_OAUTH_TIMEOUT_MS,
    expectedState,
    buildAuthUrl: (resolvedRedirectUri) => {
      const client = buildOAuthClient(input.clientId, effectiveClientSecret, {
        redirectUri: resolvedRedirectUri,
        endpoints: validatedEndpoints
      })
      return client.generateAuthUrl({
        access_type: 'offline',
        scope: [...GOOGLE_AUTH_SCOPES],
        prompt: 'consent',
        state: expectedState
      })
    },
    openAuthUrl: options.openAuthUrl
  })

  const oauthClient = buildOAuthClient(input.clientId, effectiveClientSecret, {
    redirectUri,
    endpoints: validatedEndpoints
  })

  const tokenResponse = await oauthClient.getToken(code)
  oauthClient.setCredentials(tokenResponse.tokens)
  const oauth2 = google.oauth2({
    version: 'v2',
    auth: oauthClient,
    rootUrl: validatedEndpoints?.apiRootUrl
  })
  const userInfo = await oauth2.userinfo.get()

  // Replace any previously stored credentials on fresh authorization so an old account's
  // refresh token can never bleed into a newly connected account.
  await saveGoogleSecrets(
    storagePath,
    {
      clientSecret: effectiveClientSecret,
      accessToken: tokenResponse.tokens.access_token ?? undefined,
      refreshToken: tokenResponse.tokens.refresh_token ?? undefined,
      expiryDate: tokenResponse.tokens.expiry_date ?? undefined
    },
    { replace: true }
  )

  return stripGoogleSecrets({
    connected: true,
    email: userInfo.data.email ?? undefined,
    clientId: input.clientId,
    hasClientSecret: Boolean(effectiveClientSecret),
    expiryDate: tokenResponse.tokens.expiry_date ?? undefined,
    grantedScopes:
      tokenResponse.tokens.scope?.split(' ').filter(Boolean) ?? [...GOOGLE_AUTH_SCOPES]
  })
}

async function openExternalBrowser(authUrl: string): Promise<void> {
  const safeUrl = assertAllowedExternalUrl(authUrl)
  if (!process.versions.electron) {
    throw new Error('openExternalBrowser requires the Electron runtime')
  }
  // Dynamic require keeps oauth.ts unit-testable under Vitest without Electron runtime.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { shell } = require('electron') as { shell: { openExternal(url: string): Promise<void> } }
  await shell.openExternal(safeUrl)
}

function statesMatch(expected: string, received: string | null): boolean {
  if (!received) {
    return false
  }
  const expectedBuf = Buffer.from(expected, 'utf-8')
  const receivedBuf = Buffer.from(received, 'utf-8')
  if (expectedBuf.length !== receivedBuf.length) {
    return false
  }
  return timingSafeEqual(expectedBuf, receivedBuf)
}

async function waitForOAuthCode(params: {
  callbackPort: number
  timeoutMs: number
  expectedState: string
  buildAuthUrl: (redirectUri: string) => string
  openAuthUrl?: (authUrl: string) => Promise<void> | void
}): Promise<{ code: string; redirectUri: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    let settled = false
    let resolvedRedirectUri = buildRedirectUri(params.callbackPort)

    const finish = (outcome: { ok: true; code: string } | { ok: false; error: Error }): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timeout)
      server.close()
      if (outcome.ok) {
        resolvePromise({ code: outcome.code, redirectUri: resolvedRedirectUri })
      } else {
        rejectPromise(outcome.error)
      }
    }

    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? '/', resolvedRedirectUri)

      if (url.pathname !== CALLBACK_PATH) {
        response.statusCode = 404
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.setHeader('X-Content-Type-Options', 'nosniff')
        response.end('Not found')
        return
      }

      const code = url.searchParams.get('code')
      const error = url.searchParams.get('error')
      const receivedState = url.searchParams.get('state')

      response.setHeader('Content-Type', 'text/html; charset=utf-8')
      response.setHeader('X-Content-Type-Options', 'nosniff')

      if (!statesMatch(params.expectedState, receivedState)) {
        response.statusCode = 400
        response.end(
          '<h1>Google authorization rejected</h1><p>Invalid OAuth state parameter. You can close this window.</p>'
        )
        finish({ ok: false, error: new Error('Google OAuth state mismatch') })
        return
      }

      if (error) {
        response.statusCode = 400
        response.end('<h1>Google authorization failed</h1><p>You can close this window.</p>')
        finish({ ok: false, error: new Error(error) })
        return
      }

      if (!code) {
        response.statusCode = 400
        response.end('<h1>Google authorization failed</h1><p>Missing authorization code.</p>')
        finish({ ok: false, error: new Error('Google OAuth callback missing code') })
        return
      }

      response.statusCode = 200
      response.end(
        '<h1>Authorization complete</h1><p>You can close this window and return to WritingTool.</p>'
      )
      finish({ ok: true, code })
    })

    const timeout = setTimeout(() => {
      finish({ ok: false, error: new Error('Google OAuth authorization timed out') })
    }, params.timeoutMs)

    server.on('error', (error) => {
      finish({ ok: false, error: error instanceof Error ? error : new Error(String(error)) })
    })

    server.listen(params.callbackPort, '127.0.0.1', () => {
      const address = server.address() as AddressInfo | null
      const boundPort = address?.port ?? params.callbackPort
      resolvedRedirectUri = buildRedirectUri(boundPort)

      try {
        const authUrl = assertAllowedExternalUrl(params.buildAuthUrl(resolvedRedirectUri))
        const opener = params.openAuthUrl ?? openExternalBrowser
        void Promise.resolve(opener(authUrl)).catch((error) => {
          finish({
            ok: false,
            error: error instanceof Error ? error : new Error(`Failed to open browser: ${String(error)}`)
          })
        })
      } catch (error) {
        finish({ ok: false, error: error instanceof Error ? error : new Error(String(error)) })
      }
    })
  })
}
