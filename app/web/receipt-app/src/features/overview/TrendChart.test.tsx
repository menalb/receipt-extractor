import { render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TrendChart } from './TrendChart'

/**
 * jsdom has no layout: report a size so Recharts' ResponsiveContainer draws the chart. Since 3.11.3
 * it reads the element's clientWidth/clientHeight when the observer fires, so stub both.
 */
function withChartSize() {
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(176)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      callback: ResizeObserverCallback
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback
      }
      observe(target: Element) {
        this.callback([{ target, contentRect: { width: 320, height: 176 } } as ResizeObserverEntry], this as never)
      }
      unobserve() {}
      disconnect() {}
    },
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('TrendChart', () => {
  it('has an accessible name and description (WCAG 1.1.1, 4.1.2)', async () => {
    withChartSize()
    render(
      <TrendChart
        data={[
          { month: '2026-10', label: 'Oct', total: 50, count: 2 },
          { month: '2026-11', label: 'Nov', total: 63.5, count: 3 },
        ]}
        selected="2026-11"
        onSelectMonth={() => {}}
      />,
    )
    const chart = await screen.findByRole('application')
    expect(chart).toHaveAccessibleName('Spent per month, last 12 months')
    // Browsers describe an SVG by its <desc> (SVG-AAM); the jsdom accessibility helper doesn't.
    expect(chart.querySelector(':scope > desc')).toHaveTextContent(/arrow keys/)
  })

  it("is a single Tab stop: Recharts' portal layers are kept out of the tab order", async () => {
    withChartSize()
    const { container } = render(
      <TrendChart data={[{ month: '2026-11', label: 'Nov', total: 63.5, count: 3 }]} selected="2026-11" onSelectMonth={() => {}} />,
    )
    await screen.findByRole('application')
    const layers = () => [...container.querySelectorAll('g[class*="recharts-zIndex-layer"]')]
    await waitFor(() => expect(layers().length).toBeGreaterThan(0))
    await waitFor(() => expect(layers().every((g) => g.getAttribute('tabindex') === '-1')).toBe(true))
  })
})
