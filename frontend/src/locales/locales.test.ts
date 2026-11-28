import { describe, expect, it } from 'vitest'
import en from './en/translation.json'
import fr from './fr/translation.json'

/** Every leaf key of a translation file, with the path that leads to it. */
function keys(value: unknown, prefix = ''): string[] {
  if (!value || typeof value !== 'object') return [prefix]
  return Object.entries(value).flatMap(([key, child]) => keys(child, prefix ? `${prefix}.${key}` : key))
}

describe('translations', () => {
  it('has the same keys in every locale', () => {
    expect(keys(fr).sort()).toEqual(keys(en).sort())
  })
})
