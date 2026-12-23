/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Read from disk: Vitest stubs CSS imports (even ?raw).
const css = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8')

/** Relative luminance of an achromatic `oklch(L 0 0)`: for greys OKLab lightness cubed is linear luminance. */
function luminance(value: string) {
  const match = /^oklch\(([\d.]+) 0 0\)$/.exec(value.trim())
  if (!match) throw new Error(`Expected an opaque grey oklch(L 0 0), got "${value}"`)
  return Number(match[1]) ** 3
}

const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

function tokens(block: string) {
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2]]))
}

const light = tokens(css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark) {')))
const dark = tokens(css.slice(css.indexOf('@media (prefers-color-scheme: dark) {'), css.indexOf('@layer base')))

describe('WCAG 1.4.11 non-text contrast of control borders', () => {
  it.each([
    ['light', light],
    ['dark', dark],
  ])('input borders are at least 3:1 against the page and cards (%s)', (_, theme) => {
    for (const surface of ['background', 'card']) {
      expect(contrast(luminance(theme.input), luminance(theme[surface]))).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('WCAG 2.4.11 focus not obscured', () => {
  it('scrolls focused elements clear of the sticky app bar and the bottom bars', () => {
    const html = /html \{[^}]*\}/.exec(css)![0]
    expect(html).toMatch(/scroll-padding-top: calc\(4\.5rem/) // app bar: 3.5rem
    expect(html).toMatch(/scroll-padding-bottom: calc\(6rem/) // tab bar 4rem + raised add button; Save bar ~4rem
    // Receipts list: app bar + sticky search + sticky month header.
    expect(css).toMatch(/html:has\(\[data-sticky-search\]\) \{\s*scroll-padding-top: calc\(10rem/)
  })
})

/** Relative luminance of a `#rrggbb` colour (WCAG 2). */
function hexLuminance(value: string) {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value.trim())
  if (!match) throw new Error(`Expected #rrggbb, got "${value}"`)
  const [r, g, b] = match.slice(1).map((h) => {
    const c = parseInt(h, 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

describe('WCAG 1.4.11 non-text contrast of chart lines', () => {
  it.each([
    ['light', light],
    ['dark', dark],
  ])('price chart series are at least 3:1 against the page and cards (%s)', (_, theme) => {
    for (const series of ['series-1', 'series-2', 'series-3', 'series-other']) {
      for (const surface of ['background', 'card']) {
        expect(contrast(hexLuminance(theme[series]), luminance(theme[surface])), `${series} on ${surface}`).toBeGreaterThanOrEqual(3)
      }
    }
  })
})
