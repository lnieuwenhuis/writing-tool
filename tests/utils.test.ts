import { describe, expect, it } from 'vitest'
import { calculateWordCount } from '@shared/utils'

describe('shared utils sanity', () => {
  it('counts words in TipTap JSON content', () => {
    expect(
      calculateWordCount({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'The storm broke over the harbor.' }]
          }
        ]
      })
    ).toBe(6)
  })
})
