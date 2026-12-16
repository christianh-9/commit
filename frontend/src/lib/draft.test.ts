import { describe, expect, test } from 'vitest'
import { parseDraft } from './draft'

describe('parseDraft', () => {
  test('reads a saved draft', () => {
    const raw = JSON.stringify({ startedAt: 1000, values: { notes: 'legs' } })
    expect(parseDraft(raw)).toEqual({ startedAt: 1000, values: { notes: 'legs' } })
  })

  test('a draft that was never started has no start time', () => {
    expect(parseDraft(JSON.stringify({ values: {} }))).toEqual({ startedAt: null, values: {} })
  })

  test('missing or broken data is no draft', () => {
    expect(parseDraft(null)).toBeNull()
    expect(parseDraft('{not json')).toBeNull()
    expect(parseDraft('"text"')).toBeNull()
    expect(parseDraft(JSON.stringify({ startedAt: 5 }))).toBeNull()
  })
})
