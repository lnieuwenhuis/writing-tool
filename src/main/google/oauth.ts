import http from 'http'
import { shell } from 'electron'
import { google } from 'googleapis'
import type { GoogleAuthState } from '@shared/types'

const REDIRECT_URI = 'http://127.0.0.1:34567/oauth2callback'
const GOOGLE_AUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/userinfo.email'
] as const

export function buildOAuthClient(clientId: string, clientSecret?: string) {
  return new google.auth.OAuth2(clientId, clientSecret ?? '', REDIRECT_URI)
}

export function buildConnectedOAuthClient(authState: GoogleAuthState) {
  if (!authState.clientId) {
    throw new Error('Google OAuth client is not configured')
  }

  const oauthClient = buildOAuthClient(authState.clientId, authState.clientSecret)
  oauthClient.setCredentials({
    access_token: authState.accessToken,
    refresh_token: authState.refreshToken,
    expiry_date: authState.expiryDate
  })
  return oauthClient
}

export async function connectGoogleAccount(input: {
  clientId: string
  clientSecret?: string
}): Promise<GoogleAuthState> {
  const oauthClient = buildOAuthClient(input.clientId, input.clientSecret)
  const authUrl = oauthClient.generateAuthUrl({
    access_type: 'offline',
    scope: [...GOOGLE_AUTH_SCOPES],
    prompt: 'consent'
  })

  const code = await waitForOAuthCode(authUrl)
  const tokenResponse = await oauthClient.getToken(code)
  oauthClient.setCredentials(tokenResponse.tokens)
  const oauth2 = google.oauth2({
    version: 'v2',
    auth: oauthClient
  })
  const userInfo = await oauth2.userinfo.get()

  return {
    connected: true,
    email: userInfo.data.email ?? undefined,
    clientId: input.clientId,
    clientSecret: input.clientSecret || undefined,
    accessToken: tokenResponse.tokens.access_token ?? undefined,
    refreshToken: tokenResponse.tokens.refresh_token ?? undefined,
    expiryDate: tokenResponse.tokens.expiry_date ?? undefined,
    grantedScopes: tokenResponse.tokens.scope?.split(' ').filter(Boolean) ?? [...GOOGLE_AUTH_SCOPES]
  }
}

async function waitForOAuthCode(authUrl: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = http.createServer((request, response) => {
      const url = new URL(request.url ?? '', REDIRECT_URI)
      const code = url.searchParams.get('code')
      const error = url.searchParams.get('error')

      response.statusCode = error ? 400 : 200
      response.setHeader('Content-Type', 'text/html')
      response.end(
        error
          ? '<h1>Google authorization failed</h1><p>You can close this window.</p>'
          : '<h1>Authorization complete</h1><p>You can close this window and return to WritingTool.</p>'
      )

      server.close()

      if (error) {
        reject(new Error(error))
        return
      }

      if (!code) {
        reject(new Error('Google OAuth callback missing code'))
        return
      }

      resolve(code)
    })

    server.listen(34567, '127.0.0.1', async () => {
      await shell.openExternal(authUrl)
    })

    server.on('error', reject)
  })
}
