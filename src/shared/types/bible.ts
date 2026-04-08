export type BibleScope = 'series' | 'book'
export type BibleFieldType = 'text' | 'richtext' | 'tags' | 'image-url'

export interface BibleField {
  id: string
  label: string
  type: BibleFieldType
  value: string | string[]
}

export interface BibleCategory {
  id: string
  label: string
  scope: BibleScope
}

export interface BibleEntry {
  id: string
  categoryId: string
  scope: BibleScope
  seriesId: string
  bookId?: string
  name: string
  tags: string[]
  fields: BibleField[]
  createdAt: string
  updatedAt: string
}

export interface BibleEntryInput {
  id?: string
  categoryId: string
  scope: BibleScope
  seriesId: string
  bookId?: string
  name: string
  tags?: string[]
  fields?: BibleField[]
}
