import type { Extensions, JSONContent } from '@tiptap/core'
import StarterKitModule from '@tiptap/starter-kit'
import TypographyModule from '@tiptap/extension-typography'
import {
  Table as TableBase,
  TableCell as TableCellBase,
  TableHeader as TableHeaderBase,
  TableRow as TableRowBase
} from '@tiptap/extension-table'
import { SceneDividerBase } from './scene-divider-base'

type ConfigurableExtension = {
  configure: (options?: Record<string, unknown>) => unknown
}

type ExtendableExtension = {
  name?: string
  extend: (config: Record<string, unknown>) => unknown
}

const BaseStarterKit = resolveExtension<ConfigurableExtension & ExtendableExtension>(
  StarterKitModule,
  'StarterKit'
)
// Preserve TipTap v2's exact orderedList attribute schema (without v3's `type: null`) so legacy chapters round-trip unchanged.
const StarterKit = BaseStarterKit.extend({
  addExtensions() {
    const parentExtensions =
      typeof this.parent === 'function' ? (this.parent() as ExtendableExtension[]) : []
    return parentExtensions.map((ext) =>
      ext?.name === 'orderedList' && typeof ext.extend === 'function'
        ? ext.extend({
            addAttributes() {
              const parentAttributes =
                typeof this.parent === 'function' ? (this.parent() as Record<string, unknown>) : {}
              const rest = { ...parentAttributes }
              delete rest.type
              return rest
            }
          })
        : ext
    )
  }
}) as ConfigurableExtension

const Typography = resolveExtension(TypographyModule, 'Typography')
const Table = extendWithStyleAttribute(
  TableBase as unknown as ConfigurableExtension & ExtendableExtension
)
const TableRow = extendWithStyleAttribute(TableRowBase as unknown as ExtendableExtension)
const TableHeader = extendWithStyleAttribute(TableHeaderBase as unknown as ExtendableExtension, {
  omitAlign: true
})
const TableCell = extendWithStyleAttribute(TableCellBase as unknown as ExtendableExtension, {
  omitAlign: true
})

export function createRichTextBaseExtensions(options?: {
  sceneDividerExtension?: unknown
}): Extensions {
  return [
    StarterKit.configure({
      heading: {
        levels: [1, 2, 3]
      },
      // Keep the exact v2 document schema so legacy chapters round-trip without extra trailing nodes or auto-links.
      link: false,
      underline: false,
      trailingNode: false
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

function extendWithStyleAttribute(
  extension: ExtendableExtension,
  options?: { omitAlign?: boolean }
): unknown {
  return extension.extend({
    addAttributes() {
      const parentAttributes =
        typeof this.parent === 'function' ? { ...(this.parent() as Record<string, unknown>) } : {}

      if (options?.omitAlign) {
        // WritingTool stores cell alignment in the `style` attribute for Google Docs compatibility.
        delete parentAttributes.align
      }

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
