import { promises as fs } from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createBook } from '../src/main/storage/book-storage'
import { listBibleEntries, saveBibleEntry } from '../src/main/storage/bible-storage'
import { createChapter, getChapter, updateChapter } from '../src/main/storage/chapter-storage'
import { createSeries } from '../src/main/storage/series-storage'
import { createDefaultSettings, saveSettings } from '../src/main/storage/settings-storage'
import { listChapterSnapshots } from '../src/main/storage/version-history'
import { exportChapterToSourceGoogleDoc } from '../src/main/google/chapter-export'
import { syncImportedGoogleDocs } from '../src/main/google/import-sync'
import {
  buildConnectedOAuthClient,
  connectGoogleAccount,
  GOOGLE_AUTH_SCOPES,
  type GoogleEndpointsConfig
} from '../src/main/google/oauth'
import { readGoogleSecrets, setSecretStorePathForTests } from '../src/main/google/secret-store'
import { extractText } from '../src/shared/utils'

interface FakeGoogleState {
  tokenRequests: Array<Record<string, string>>
  exportedDocHtmlById: Record<string, string>
  updatedDocs: Array<{ docId: string; body: string }>
  docsBatchUpdates: Array<{ docId: string; body: unknown }>
  docRevisionById: Record<string, string>
  failExportDocId?: string
  omitRefreshTokenOnAuthCode?: boolean
  userinfoEmail?: string
}

async function startFakeGoogleServer(state: FakeGoogleState): Promise<{
  server: http.Server
  baseUrl: string
}> {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const chunks: Buffer[] = []
    req.on('data', (chunk: Buffer) => chunks.push(chunk))
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf-8')

      if (url.pathname === '/token' && req.method === 'POST') {
        const params = Object.fromEntries(new URLSearchParams(rawBody).entries())
        state.tokenRequests.push(params)

        if (params.grant_type === 'refresh_token') {
          res.statusCode = 200
          res.setHeader('Content-Type', 'application/json')
          res.end(
            JSON.stringify({
              access_token: 'refreshed-access-token-456',
              expires_in: 3600,
              token_type: 'Bearer',
              scope: GOOGLE_AUTH_SCOPES.join(' ')
            })
          )
          return
        }

        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            access_token: state.omitRefreshTokenOnAuthCode
              ? 'second-account-access-token'
              : 'initial-access-token-123',
            ...(state.omitRefreshTokenOnAuthCode
              ? {}
              : { refresh_token: 'initial-refresh-token-123' }),
            expires_in: 3600,
            token_type: 'Bearer',
            scope: GOOGLE_AUTH_SCOPES.join(' ')
          })
        )
        return
      }

      if (url.pathname === '/oauth2/v2/userinfo' && req.method === 'GET') {
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ email: state.userinfoEmail ?? 'fake-author@example.com' }))
        return
      }

      const fileMetaMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)$/)
      if (fileMetaMatch && req.method === 'GET') {
        const docId = decodeURIComponent(fileMetaMatch[1])
        const rev = state.docRevisionById[docId] ?? 'rev-1'
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            id: docId,
            modifiedTime: '2026-12-26T00:00:00.000Z',
            headRevisionId: rev
          })
        )
        return
      }

      const exportMatch = url.pathname.match(/^\/drive\/v3\/files\/([^/]+)\/export$/)
      if (exportMatch && req.method === 'GET') {
        const docId = decodeURIComponent(exportMatch[1])
        if (state.failExportDocId === docId) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: { code: 500, message: 'Simulated Drive outage' } }))
          return
        }
        const html = state.exportedDocHtmlById[docId]
        if (!html) {
          res.statusCode = 404
          res.end('Not found')
          return
        }
        res.statusCode = 200
        res.setHeader('Content-Type', 'text/html; charset=utf-8')
        res.end(html)
        return
      }

      const uploadMatch = url.pathname.match(/^\/upload\/drive\/v3\/files\/([^/]+)$/)
      if (uploadMatch && (req.method === 'PATCH' || req.method === 'PUT')) {
        const docId = decodeURIComponent(uploadMatch[1])
        state.updatedDocs.push({ docId, body: rawBody })
        const nextRev = `rev-${state.updatedDocs.length + 1}`
        state.docRevisionById[docId] = nextRev
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            id: docId,
            modifiedTime: new Date().toISOString(),
            headRevisionId: nextRev
          })
        )
        return
      }

      const docsGetMatch = url.pathname.match(/^\/v1\/documents\/([^/:]+)$/)
      if (docsGetMatch && req.method === 'GET') {
        const docId = decodeURIComponent(docsGetMatch[1])
        const rev = state.docRevisionById[docId] ?? 'rev-1'
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            documentId: docId,
            revisionId: `docs-${rev}`,
            body: {
              content: [
                {
                  startIndex: 42,
                  table: { rows: 1, columns: 3 }
                }
              ]
            }
          })
        )
        return
      }

      const docsBatchMatch = url.pathname.match(/^\/v1\/documents\/([^/:]+):batchUpdate$/)
      if (docsBatchMatch && req.method === 'POST') {
        const docId = decodeURIComponent(docsBatchMatch[1])
        state.docsBatchUpdates.push({ docId, body: JSON.parse(rawBody) })
        // Simulate real Google Docs behavior where batchUpdate advances the document revision.
        const nextRev = `rev-styled-${state.docsBatchUpdates.length}`
        state.docRevisionById[docId] = nextRev
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/json')
        res.end(
          JSON.stringify({
            documentId: docId,
            writeControl: { requiredRevisionId: `docs-${nextRev}` },
            replies: []
          })
        )
        return
      }

      res.statusCode = 404
      res.end(`Unhandled fake Google route: ${req.method} ${url.pathname}`)
    })
  })

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })

  const address = server.address() as AddressInfo
  return { server, baseUrl: `http://127.0.0.1:${address.port}` }
}

describe('Google OAuth, Drive & Docs integration against local loopback fakes', () => {
  let tempDir: string
  let storagePath: string
  let secretsPath: string
  let fakeServer: http.Server | undefined
  let endpoints: GoogleEndpointsConfig
  let fakeState: FakeGoogleState

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(join(tmpdir(), 'wt-google-fake-'))
    storagePath = join(tempDir, 'WritingTool')
    secretsPath = join(tempDir, 'userData', 'google-secrets.json')
    await fs.mkdir(storagePath, { recursive: true })
    setSecretStorePathForTests(secretsPath)

    fakeState = {
      tokenRequests: [],
      exportedDocHtmlById: {},
      updatedDocs: [],
      docsBatchUpdates: [],
      docRevisionById: {}
    }
    const started = await startFakeGoogleServer(fakeState)
    fakeServer = started.server
    endpoints = {
      oauth2AuthBaseUrl: `${started.baseUrl}/auth`,
      oauth2TokenUrl: `${started.baseUrl}/token`,
      apiRootUrl: started.baseUrl
    }
  })

  afterEach(async () => {
    setSecretStorePathForTests(undefined)
    if (fakeServer) {
      await new Promise<void>((resolve) => fakeServer!.close(() => resolve()))
      fakeServer = undefined
    }
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('rejects OAuth callback with mismatched state and ignores /favicon.ico requests', async () => {
    await expect(
      connectGoogleAccount(
        storagePath,
        { clientId: 'test-client-id', clientSecret: 'test-client-secret' },
        {
          callbackPort: 0,
          timeoutMs: 5000,
          endpoints,
          openAuthUrl: async (authUrl) => {
            const parsed = new URL(authUrl)
            const redirectUri = parsed.searchParams.get('redirect_uri')!
            const callbackOrigin = new URL(redirectUri).origin

            // Browser favicon request must return 404 without aborting OAuth flow
            const faviconRes = await fetch(`${callbackOrigin}/favicon.ico`)
            expect(faviconRes.status).toBe(404)

            // Forged state must be rejected with 400
            const badStateRes = await fetch(`${redirectUri}?code=forged&state=wrong-state`)
            expect(badStateRes.status).toBe(400)
          }
        }
      )
    ).rejects.toThrow(/state mismatch/i)
  })

  it('completes OAuth flow, stores tokens only in local secret store, and persists token refreshes', async () => {
    const authState = await connectGoogleAccount(
      storagePath,
      { clientId: 'test-client-id', clientSecret: 'test-client-secret' },
      {
        callbackPort: 0,
        timeoutMs: 5000,
        endpoints,
        openAuthUrl: async (authUrl) => {
          const parsed = new URL(authUrl)
          const redirectUri = parsed.searchParams.get('redirect_uri')!
          const state = parsed.searchParams.get('state')!
          expect(state.length).toBeGreaterThanOrEqual(32)

          const callbackRes = await fetch(`${redirectUri}?code=valid-auth-code&state=${state}`)
          expect(callbackRes.status).toBe(200)
          expect(callbackRes.headers.get('content-type')).toContain('charset=utf-8')
        }
      }
    )

    expect(authState.connected).toBe(true)
    expect(authState.email).toBe('fake-author@example.com')
    expect(authState.hasClientSecret).toBe(true)
    expect(authState.clientSecret).toBeUndefined()
    expect(authState.accessToken).toBeUndefined()
    expect(authState.refreshToken).toBeUndefined()

    const savedSettings = await saveSettings({
      ...createDefaultSettings(storagePath),
      googleAuth: authState
    })
    const rawSettingsJson = await fs.readFile(join(storagePath, 'settings.json'), 'utf-8')
    expect(rawSettingsJson).not.toContain('initial-access-token-123')
    expect(rawSettingsJson).not.toContain('initial-refresh-token-123')
    expect(rawSettingsJson).not.toContain('test-client-secret')

    const secrets = await readGoogleSecrets(storagePath)
    expect(secrets.accessToken).toBe('initial-access-token-123')
    expect(secrets.refreshToken).toBe('initial-refresh-token-123')
    expect(secrets.clientSecret).toBe('test-client-secret')

    // Trigger a token refresh and verify the refreshed access token is persisted automatically
    const oauthClient = await buildConnectedOAuthClient(storagePath, savedSettings.googleAuth!, {
      endpoints
    })
    await oauthClient.refreshAccessToken()

    const deadline = Date.now() + 3000
    let refreshedSecrets = await readGoogleSecrets(storagePath)
    while (refreshedSecrets.accessToken !== 'refreshed-access-token-456' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25))
      refreshedSecrets = await readGoogleSecrets(storagePath)
    }
    expect(refreshedSecrets.accessToken).toBe('refreshed-access-token-456')
    expect(refreshedSecrets.refreshToken).toBe('initial-refresh-token-123')

    // Fresh reconnection without a refresh_token must replace stored credentials (never keep old account's refresh token)
    fakeState.omitRefreshTokenOnAuthCode = true
    fakeState.userinfoEmail = 'second-author@example.com'
    const reconnectedAuth = await connectGoogleAccount(
      storagePath,
      { clientId: 'test-client-id', clientSecret: 'test-client-secret' },
      {
        callbackPort: 0,
        timeoutMs: 5000,
        endpoints,
        openAuthUrl: async (authUrl) => {
          const parsed = new URL(authUrl)
          const redirectUri = parsed.searchParams.get('redirect_uri')!
          const state = parsed.searchParams.get('state')!
          await fetch(`${redirectUri}?code=second-code&state=${state}`)
        }
      }
    )
    expect(reconnectedAuth.email).toBe('second-author@example.com')
    const replacedSecrets = await readGoogleSecrets(storagePath)
    expect(replacedSecrets.accessToken).toBe('second-account-access-token')
    expect(replacedSecrets.refreshToken).toBeUndefined()
  })

  it('imports chapters & bibles safely (pre-sync snapshot, HTML sanitization, .gdoc containment) and exports chapters + table styles', async () => {
    const authState = await connectGoogleAccount(
      storagePath,
      { clientId: 'test-client-id', clientSecret: 'test-client-secret' },
      {
        callbackPort: 0,
        timeoutMs: 5000,
        endpoints,
        openAuthUrl: async (authUrl) => {
          const parsed = new URL(authUrl)
          const redirectUri = parsed.searchParams.get('redirect_uri')!
          const state = parsed.searchParams.get('state')!
          await fetch(`${redirectUri}?code=ok&state=${state}`)
        }
      }
    )
    const settings = await saveSettings({
      ...createDefaultSettings(storagePath),
      googleAuth: authState
    })

    const series = await createSeries(storagePath, { name: 'Chronicles of Iron' })
    const book = await createBook(storagePath, { seriesId: series.id, title: 'Book 1' })

    const libraryBookDir = join(tempDir, 'Chronicles of Iron', 'Book 1')
    await fs.mkdir(libraryBookDir, { recursive: true })
    const chapterGdocPath = join(libraryBookDir, 'Chapter 1.gdoc')
    const bibleGdocPath = join(libraryBookDir, 'Series Bible.gdoc')
    const failingGdocPath = join(libraryBookDir, 'Chapter 2.gdoc')
    await fs.writeFile(chapterGdocPath, JSON.stringify({ doc_id: 'doc-ch-1' }), 'utf-8')
    await fs.writeFile(bibleGdocPath, JSON.stringify({ doc_id: 'doc-bible-1' }), 'utf-8')
    await fs.writeFile(failingGdocPath, JSON.stringify({ doc_id: 'doc-fail-500' }), 'utf-8')

    // Chapter 1: existing imported chapter with a recent local edit (within auto-snapshot window)
    // that gets upgraded to HTML fidelity when the remote doc has a table.
    const ch1Summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 1'
    })
    const ch1 = await getChapter(storagePath, series.id, book.id, ch1Summary.id)
    await updateChapter(storagePath, {
      ...ch1,
      notes: `Imported source: Chapter 1.gdoc\nPath: ${chapterGdocPath}`,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Earlier plain draft.' }] }]
      }
    })
    const ch1Reloaded = await getChapter(storagePath, series.id, book.id, ch1Summary.id)
    await updateChapter(storagePath, {
      ...ch1Reloaded,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Earlier plain draft revised.' }] }]
      }
    })

    // Chapter 2: existing local text linked to failing 500 doc (must remain untouched!)
    const ch2Summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 2'
    })
    const ch2 = await getChapter(storagePath, series.id, book.id, ch2Summary.id)
    await updateChapter(storagePath, {
      ...ch2,
      notes: `Imported source: Chapter 2.gdoc\nPath: ${failingGdocPath}`,
      content: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Precious local prose.' }] }]
      }
    })

    // Chapter 3: malicious out-of-library .gdoc path must be skipped with warning
    const ch3Summary = await createChapter(storagePath, {
      seriesId: series.id,
      bookId: book.id,
      title: 'Chapter 3'
    })
    const ch3 = await getChapter(storagePath, series.id, book.id, ch3Summary.id)
    await updateChapter(storagePath, {
      ...ch3,
      notes: 'Imported source: evil.gdoc\nPath: /etc/passwd.gdoc'
    })

    // Series bible pointer linked to bibleGdocPath
    await saveBibleEntry(storagePath, {
      id: 'bible-pointer-1',
      scope: 'series',
      seriesId: series.id,
      categoryId: 'lore',
      name: 'Series Bible',
      summary: 'Imported Google Doc bible',
      tags: ['imported', 'google-doc'],
      fields: [{ id: 'f1', label: 'Source File', type: 'text', value: bibleGdocPath }],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    })

    fakeState.exportedDocHtmlById['doc-ch-1'] =
      '<html><body><p onclick="alert(1)">The storm broke over Ironhold.<script>steal()</script></p><table><tr><td><p>[Quest Updated]</p></td></tr></table></body></html>'
    fakeState.exportedDocHtmlById['doc-bible-1'] =
      '<html><body><h1>Characters</h1><h2>Kael Vance &#128293;</h2><p>A resolute blacksmith.</p></body></html>'
    fakeState.failExportDocId = 'doc-fail-500'

    const syncSummary = await syncImportedGoogleDocs(storagePath, settings, { endpoints })
    expect(syncSummary.chaptersImported).toBe(1)
    expect(syncSummary.bibleEntriesUpserted).toBeGreaterThanOrEqual(1)
    expect(syncSummary.warnings?.some((w) => w.includes('outside the workspace library'))).toBe(true)
    expect(syncSummary.warnings?.some((w) => w.includes('Chapter 2'))).toBe(true)

    // Verify Chapter 1 was imported and sanitized, and has a pre-sync snapshot
    const importedCh1 = await getChapter(storagePath, series.id, book.id, ch1Summary.id)
    expect(extractText(importedCh1.content)).toContain('The storm broke over Ironhold.')
    expect(extractText(importedCh1.content)).not.toContain('steal()')
    const snapshots = await listChapterSnapshots(storagePath, ch1Summary.id)
    expect(snapshots.some((s) => s.reason === 'pre-sync')).toBe(true)

    // Verify Chapter 2 local prose was untouched despite Drive 500 error
    const untouchedCh2 = await getChapter(storagePath, series.id, book.id, ch2Summary.id)
    expect(extractText(untouchedCh2.content)).toBe('Precious local prose.')

    // Verify Bible entry parsed with emoji intact
    const seriesBible = await listBibleEntries({
      storagePath,
      scope: 'series',
      seriesId: series.id
    })
    expect(seriesBible.some((entry) => entry.name.includes('Kael Vance') && entry.name.includes('🔥'))).toBe(true)

    // Now test chapter export with a styled LitRPG System Box table
    const chapterWithTable = {
      ...importedCh1,
      content: {
        type: 'doc',
        content: [
          {
            type: 'table',
            content: [
              {
                type: 'tableRow',
                content: [
                  {
                    type: 'tableCell',
                    attrs: { style: 'background-color: #1e293b' },
                    content: [{ type: 'paragraph', content: [{ type: 'text', text: '[Level Up!]' }] }]
                  }
                ]
              }
            ]
          }
        ]
      }
    }

    const exported = await exportChapterToSourceGoogleDoc(storagePath, chapterWithTable, settings, {
      endpoints
    })
    expect(exported.exported).toBe(true)
    expect(exported.updatedSummary?.notes).toContain('[google-doc-rev:rev-styled-1]')
    expect(fakeState.updatedDocs).toHaveLength(1)
    expect(fakeState.updatedDocs[0].docId).toBe('doc-ch-1')
    expect(fakeState.updatedDocs[0].body).toContain('[Level Up!]')
    expect(fakeState.docsBatchUpdates).toHaveLength(1)
    expect(fakeState.docsBatchUpdates[0].docId).toBe('doc-ch-1')

    // Consecutive export using the returned post-style summary metadata succeeds without false conflict
    const exportedSecondTime = await exportChapterToSourceGoogleDoc(
      storagePath,
      { ...chapterWithTable, ...exported.updatedSummary },
      settings,
      { endpoints }
    )
    expect(exportedSecondTime.exported).toBe(true)
    expect(exportedSecondTime.updatedSummary?.notes).toContain('[google-doc-rev:rev-styled-2]')
    expect(fakeState.updatedDocs).toHaveLength(2)
  })
})
