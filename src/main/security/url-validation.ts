import { basename, dirname, isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(['https:', 'http:'])

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) {
      return true
    }
  }
  return false
}

export function isAllowedExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') {
    return false
  }

  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > 4096 || hasControlCharacters(trimmed)) {
    return false
  }

  try {
    const parsed = new URL(trimmed)
    return ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol) && Boolean(parsed.hostname)
  } catch {
    return false
  }
}

export function assertAllowedExternalUrl(rawUrl: string): string {
  if (!isAllowedExternalUrl(rawUrl)) {
    throw new Error(`Blocked disallowed external URL: ${String(rawUrl).slice(0, 120)}`)
  }

  return new URL(rawUrl.trim()).toString()
}

export function isAllowedNavigationUrl(
  targetUrl: string,
  options: { rendererDevUrl?: string; rendererDir: string }
): boolean {
  if (typeof targetUrl !== 'string' || !targetUrl.trim()) {
    return false
  }

  try {
    const parsed = new URL(targetUrl)

    if (options.rendererDevUrl) {
      const devOrigin = new URL(options.rendererDevUrl).origin
      return parsed.origin === devOrigin
    }

    if (parsed.protocol !== 'file:') {
      return false
    }

    const filePath = resolve(fileURLToPath(parsed))
    const allowedDir = resolve(options.rendererDir)
    const rel = relative(allowedDir, filePath)
    return !rel.startsWith('..') && !isAbsolute(rel)
  } catch {
    return false
  }
}

export function isLoopbackTestEndpoint(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string') {
    return false
  }

  try {
    const parsed = new URL(rawUrl.trim())
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
    )
  } catch {
    return false
  }
}

export function assertLoopbackTestEndpoint(rawUrl: string, label: string): string {
  if (!isLoopbackTestEndpoint(rawUrl)) {
    throw new Error(`${label} override must be a loopback http://127.0.0.1 or http://localhost URL`)
  }

  return new URL(rawUrl.trim()).toString().replace(/\/+$/, '')
}

export function resolveAllowedGdocRoot(storagePath: string): string {
  const resolved = resolve(storagePath)
  return basename(resolved) === 'WritingTool' ? dirname(resolved) : resolved
}

export function isGdocPathWithinLibrary(storagePath: string, candidatePath: string): boolean {
  if (typeof candidatePath !== 'string') {
    return false
  }

  const trimmed = candidatePath.trim()
  if (!trimmed || trimmed.includes('\0') || !isAbsolute(trimmed)) {
    return false
  }

  if (!trimmed.toLowerCase().endsWith('.gdoc')) {
    return false
  }

  const allowedRoot = resolveAllowedGdocRoot(storagePath)
  const resolvedCandidate = resolve(trimmed)
  const rel = relative(allowedRoot, resolvedCandidate)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

export function assertGdocPathWithinLibrary(storagePath: string, candidatePath: string): string {
  if (!isGdocPathWithinLibrary(storagePath, candidatePath)) {
    throw new Error(`Blocked .gdoc path outside library root: ${candidatePath}`)
  }

  return resolve(candidatePath.trim())
}
