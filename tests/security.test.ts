import { promises as fs } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  assertAllowedExternalUrl,
  assertGdocPathWithinLibrary,
  isAllowedExternalUrl,
  isAllowedNavigationUrl,
  isGdocPathWithinLibrary,
  isLoopbackTestEndpoint
} from '../src/main/security/url-validation'
import {
  validateBibleEntryInput,
  validateBookExportRequest,
  validateChapterSaveInput,
  validateGoogleConnectInput,
  validateSetupStorageInput
} from '../src/main/security/ipc-validation'
import { escapeHtmlAttribute, htmlToTipTap, sanitizeIncomingHtml } from '../src/main/google/docs-converter'
import { htmlToStructuredText } from '../src/main/google/html-import'
import {
  clearGoogleTokens,
  readGoogleSecrets,
  setSecretStorePathForTests
} from '../src/main/google/secret-store'
import { createDefaultSettings, loadSettings, saveSettings } from '../src/main/storage/settings-storage'
import { extractText } from '../src/shared/utils'

describe('Electron & IPC security hardening', () => {
  let tempDir: string
  let storagePath: string
  let secretsPath: string

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(join(tmpdir(), 'wt-security-'))
    storagePath = join(tempDir, 'WritingTool')
    secretsPath = join(tempDir, 'userData', 'google-secrets.json')
    await fs.mkdir(storagePath, { recursive: true })
    setSecretStorePathForTests(secretsPath)
  })

  afterEach(async () => {
    setSecretStorePathForTests(undefined)
    await fs.rm(tempDir, { recursive: true, force: true })
  })

  it('allows only http/https external URLs and blocks dangerous schemes', () => {
    expect(isAllowedExternalUrl('https://accounts.google.com/o/oauth2/v2/auth')).toBe(true)
    expect(isAllowedExternalUrl('http://127.0.0.1:4410/oauth2callback')).toBe(true)

    expect(isAllowedExternalUrl('file:///etc/passwd')).toBe(false)
    expect(isAllowedExternalUrl('javascript:alert(1)')).toBe(false)
    expect(isAllowedExternalUrl('data:text/html,<script>alert(1)</script>')).toBe(false)
    expect(isAllowedExternalUrl('smb://evil.local/share')).toBe(false)
    expect(isAllowedExternalUrl('ms-msdt:/id PCWDiagnostic')).toBe(false)
    expect(() => assertAllowedExternalUrl('file:///etc/passwd')).toThrow(/Blocked disallowed external URL/)
  })

  it('restricts window navigation to app renderer URLs only', () => {
    const rendererDir = '/app/out/renderer'
    expect(isAllowedNavigationUrl('file:///app/out/renderer/index.html', { rendererDir })).toBe(true)
    expect(isAllowedNavigationUrl('file:///etc/passwd', { rendererDir })).toBe(false)
    expect(isAllowedNavigationUrl('https://evil.example/phish', { rendererDir })).toBe(false)
    expect(
      isAllowedNavigationUrl('http://127.0.0.1:5173/index.html', {
        rendererDir,
        rendererDevUrl: 'http://127.0.0.1:5173'
      })
    ).toBe(true)
    expect(
      isAllowedNavigationUrl('https://evil.example/', {
        rendererDir,
        rendererDevUrl: 'http://127.0.0.1:5173'
      })
    ).toBe(false)
  })

  it('restricts test endpoint overrides strictly to loopback HTTP', () => {
    expect(isLoopbackTestEndpoint('http://127.0.0.1:4410')).toBe(true)
    expect(isLoopbackTestEndpoint('http://localhost:4410/token')).toBe(true)
    expect(isLoopbackTestEndpoint('https://evil.example/token')).toBe(false)
    expect(isLoopbackTestEndpoint('http://169.254.169.254/latest')).toBe(false)
  })

  it('enforces .gdoc path containment inside the workspace library root', () => {
    const validSiblingGdoc = join(tempDir, 'My Series', 'Book 1', 'Chapter 1.gdoc')
    expect(isGdocPathWithinLibrary(storagePath, validSiblingGdoc)).toBe(true)
    expect(assertGdocPathWithinLibrary(storagePath, validSiblingGdoc)).toBe(validSiblingGdoc)

    expect(isGdocPathWithinLibrary(storagePath, '/etc/passwd')).toBe(false)
    expect(isGdocPathWithinLibrary(storagePath, '/etc/passwd.gdoc')).toBe(false)
    expect(isGdocPathWithinLibrary(storagePath, join(tempDir, '..', 'outside.gdoc'))).toBe(false)
    expect(isGdocPathWithinLibrary(storagePath, join(tempDir, 'My Series', 'notes.txt'))).toBe(false)
    expect(() => assertGdocPathWithinLibrary(storagePath, '/etc/passwd.gdoc')).toThrow(
      /Blocked \.gdoc path/
    )
  })

  it('validates IPC payloads strictly and rejects traversal, invalid enums, and wrong extensions', () => {
    expect(() => validateSetupStorageInput({ storagePath: 'relative/path' })).toThrow(/absolute/)
    expect(() => validateGoogleConnectInput({ clientId: '   ' })).toThrow(/cannot be empty/)

    expect(() =>
      validateBookExportRequest({
        seriesId: '../escape',
        bookId: 'book-1',
        format: 'docx',
        outputPath: '/tmp/out.docx'
      })
    ).toThrow(/Invalid seriesId/)

    expect(() =>
      validateBookExportRequest({
        seriesId: 'series-1',
        bookId: 'book-1',
        format: 'pdf',
        outputPath: '/tmp/out.exe'
      })
    ).toThrow(/must end with \.pdf/)

    expect(() =>
      validateBibleEntryInput({
        id: 'entry-1',
        scope: 'invalid',
        seriesId: 's1',
        categoryId: 'characters',
        name: 'Kael',
        summary: '',
        tags: [],
        fields: []
      })
    ).toThrow(/Invalid bible scope/)

    expect(() =>
      validateChapterSaveInput({
        chapter: {
          id: 'c1',
          bookId: 'b1',
          seriesId: 's1',
          title: 'Ch 1',
          status: 'corrupted-status',
          content: { type: 'doc', content: [] }
        }
      })
    ).toThrow(/Invalid chapter status/)
  })

  it('sanitizes incoming HTML, escapes all attribute characters, and preserves non-BMP emojis', () => {
    const dirtyHtml =
      '<p onclick="alert(1)">Hello <script>evil()</script><iframe src="https://evil.example"></iframe><a href="javascript:alert(2)">world</a></p>'
    const sanitized = sanitizeIncomingHtml(dirtyHtml)
    expect(sanitized).not.toContain('<script')
    expect(sanitized).not.toContain('<iframe')
    expect(sanitized).not.toContain('onclick')
    expect(sanitized).not.toContain('javascript:')

    const doc = htmlToTipTap(dirtyHtml)
    expect(extractText(doc)).toContain('Hello')
    expect(extractText(doc)).toContain('world')
    expect(extractText(doc)).not.toContain('evil()')

    expect(escapeHtmlAttribute(`a & b <c> "d" 'e'`)).toBe('a &amp; b &lt;c&gt; &quot;d&quot; &#39;e&#39;')

    const structured = htmlToStructuredText(
      '<h1>Chapter 1 &#128293; &#x1F680;</h1><p>Magic &#55296; works</p>'
    )
    expect(structured).toContain('🔥')
    expect(structured).toContain('🚀')
    expect(structured).toContain('Magic  works')
  })

  it('migrates legacy plaintext OAuth secrets out of settings.json into the local 0o600 secret store', async () => {
    const settingsPath = join(storagePath, 'settings.json')
    const legacySettings = {
      ...createDefaultSettings(storagePath),
      googleAuth: {
        connected: true,
        email: 'author@example.com',
        clientId: 'client-123',
        clientSecret: 'super-secret-value',
        accessToken: 'access-token-xyz',
        refreshToken: 'refresh-token-abc'
      }
    }
    await fs.writeFile(settingsPath, JSON.stringify(legacySettings, null, 2), 'utf-8')

    const loaded = await loadSettings(storagePath)
    expect(loaded?.googleAuth?.connected).toBe(true)
    expect(loaded?.googleAuth?.hasClientSecret).toBe(true)
    expect(loaded?.googleAuth?.clientSecret).toBeUndefined()
    expect(loaded?.googleAuth?.accessToken).toBeUndefined()
    expect(loaded?.googleAuth?.refreshToken).toBeUndefined()

    const rawOnDisk = await fs.readFile(settingsPath, 'utf-8')
    expect(rawOnDisk).not.toContain('super-secret-value')
    expect(rawOnDisk).not.toContain('access-token-xyz')
    expect(rawOnDisk).not.toContain('refresh-token-abc')

    const secrets = await readGoogleSecrets(storagePath)
    expect(secrets.clientSecret).toBe('super-secret-value')
    expect(secrets.accessToken).toBe('access-token-xyz')
    expect(secrets.refreshToken).toBe('refresh-token-abc')

    if (process.platform !== 'win32') {
      const stat = await fs.stat(secretsPath)
      expect(stat.mode & 0o777).toBe(0o600)
    }

    // Saving updated settings must never re-introduce plaintext tokens into settings.json
    const saved = await saveSettings({
      ...loaded!,
      dailyWordCountGoal: 2500
    })
    expect(saved.googleAuth?.hasClientSecret).toBe(true)
    expect(saved.googleAuth?.accessToken).toBeUndefined()

    await clearGoogleTokens(storagePath)
    const afterDisconnect = await readGoogleSecrets(storagePath)
    expect(afterDisconnect.accessToken).toBeUndefined()
    expect(afterDisconnect.refreshToken).toBeUndefined()
    expect(afterDisconnect.clientSecret).toBe('super-secret-value')
  })
})
