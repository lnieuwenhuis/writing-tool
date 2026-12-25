import { resolve } from 'path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

const PRODUCTION_META_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ')

function cspMetaPlugin(): Plugin {
  let isServe = false
  return {
    name: 'writing-tool-csp-meta',
    configResolved(config) {
      isServe = config.command === 'serve'
    },
    transformIndexHtml(html) {
      if (isServe) {
        return html
      }

      const metaTag = `<meta http-equiv="Content-Security-Policy" content="${PRODUCTION_META_CSP}" />`
      return html.replace('<head>', `<head>\n    ${metaTag}`)
    }
  }
}

export default defineConfig({
  main: {
    resolve: {
      alias: {
        '@main': resolve('src/main'),
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    resolve: {
      alias: {
        '@shared': resolve('src/shared')
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer'),
        '@shared': resolve('src/shared')
      }
    },
    plugins: [react(), cspMetaPlugin()]
  }
})
