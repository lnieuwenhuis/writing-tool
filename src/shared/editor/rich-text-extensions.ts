import type { Extensions, JSONContent } from '@tiptap/core'
import StarterKitModule from '@tiptap/starter-kit'
import TypographyModule from '@tiptap/extension-typography'
import TableModule from '@tiptap/extension-table'
import TableRowModule from '@tiptap/extension-table-row'
import TableHeaderModule from '@tiptap/extension-table-header'
import TableCellModule from '@tiptap/extension-table-cell'
import { SceneDividerBase } from './scene-divider-base'

type ConfigurableExtension = {
  configure: (options?: Record<string, unknown>) => unknown
}

type ExtendableExtension = {
  extend: (config: Record<string, unknown>) => unknown
}

const StarterKit = resolveExtension<ConfigurableExtension>(StarterKitModule, 'StarterKit')
const Typography = resolveExtension(TypographyModule, 'Typography')
const Table = extendWithStyleAttribute(resolveExtension<ConfigurableExtension & ExtendableExtension>(TableModule, 'Table'))
const TableRow = extendWithStyleAttribute(resolveExtension<ExtendableExtension>(TableRowModule, 'TableRow'))
const TableHeader = extendWithStyleAttribute(resolveExtension<ExtendableExtension>(TableHeaderModule, 'TableHeader'))
const TableCell = extendWithStyleAttribute(resolveExtension<ExtendableExtension>(TableCellModule, 'TableCell'))

export function createRichTextBaseExtensions(options?: {
  sceneDividerExtension?: unknown
}): Extensions {
  return [
    StarterKit.configure({
      heading: {
        levels: [1, 2, 3]
      }
    }),
    Typography,
    (Table as ConfigurableExtension).configure({
      resizable: true
    }),
    TableRow,
    TableHeader,
    TableCell,
    (options?.sceneDividerExtension ?? SceneDividerBase) as Extensions[number]
  ] as Extensions
}

export function hasNodeType(content: JSONContent | undefined, nodeType: string): boolean {
  if (!content) {
    return false
  }

  if (content.type === nodeType) {
    return true
  }

  return (content.content ?? []).some((node) => hasNodeType(node, nodeType))
}

function extendWithStyleAttribute(extension: ExtendableExtension): unknown {
  return extension.extend({
    addAttributes() {
      const parentAttributes =
        typeof this.parent === 'function' ? (this.parent() as Record<string, unknown>) : {}

      return {
        ...parentAttributes,
        style: {
          default: null,
          parseHTML: (element: HTMLElement) => normalizeStyleValue(element),
          renderHTML: (attributes: { style?: string | null }) =>
            attributes.style
              ? {
                  style: attributes.style
                }
              : {}
        }
      }
    }
  })
}

function normalizeStyleValue(element: HTMLElement): string | null {
  const declarations = [
    ...(element.getAttribute('style')?.split(';') ?? []),
    ...readPresentationalAttributes(element)
  ]
    .map((entry) => entry.trim())
    .filter(Boolean)

  if (declarations.length === 0) {
    return null
  }

  return Array.from(new Set(declarations)).join('; ')
}

function readPresentationalAttributes(element: HTMLElement): string[] {
  const tagName = element.tagName.toLowerCase()
  const declarations: string[] = []

  if (tagName === 'table' && element.getAttribute('align')?.toLowerCase() === 'center') {
    declarations.push('margin-left: auto', 'margin-right: auto')
  }

  if (tagName === 'table') {
    const width = element.getAttribute('width')
    if (width) {
      declarations.push(`width: ${width}px`)
    }
  }

  if (tagName === 'td' || tagName === 'th') {
    const align = element.getAttribute('align')
    const verticalAlign = element.getAttribute('valign')
    const backgroundColor = element.getAttribute('bgcolor')
    const width = element.getAttribute('width')
    const borderColor = element.getAttribute('bordercolor')

    if (align) {
      declarations.push(`text-align: ${align}`)
    }

    if (verticalAlign) {
      declarations.push(`vertical-align: ${verticalAlign}`)
    }

    if (backgroundColor) {
      declarations.push(`background-color: ${backgroundColor}`)
    }

    if (width) {
      declarations.push(`width: ${width}px`)
    }

    if (borderColor) {
      declarations.push(`border-color: ${borderColor}`)
    }
  }

  return declarations
}

function resolveExtension<T>(moduleValue: unknown, namedExport: string): T {
  if (moduleValue && typeof moduleValue === 'object') {
    const typedModule = moduleValue as Record<string, T | undefined>
    if (typedModule.default) {
      return typedModule.default
    }

    if (typedModule[namedExport]) {
      return typedModule[namedExport] as T
    }
  }

  return moduleValue as T
}
