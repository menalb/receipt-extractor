import { useCallback, useState } from 'react'

export const PRICE_TRACKER_KEY = 'price-tracker:v1'

interface TermPrefs {
  /** Spellings the user ticked for this search term. */
  keys: string[]
  /** Excluded points (pointId) the user chose to include. */
  included: string[]
}

type Prefs = Record<string, TermPrefs>

function read(): Prefs {
  try {
    const raw = localStorage.getItem(PRICE_TRACKER_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Prefs) : {}
  } catch {
    return {}
  }
}

function write(prefs: Prefs) {
  try {
    localStorage.setItem(PRICE_TRACKER_KEY, JSON.stringify(prefs))
  } catch {
    // Storage unavailable (private mode): the choices just aren't remembered.
  }
}

const EMPTY: TermPrefs = { keys: [], included: [] }

/**
 * The price tracker's choices for one (normalised) search term, remembered in this browser only.
 * Step 3 of the price tracker moves them to the backend as saved products.
 */
export function usePriceTrackerPrefs(term: string) {
  const [prefs, setPrefs] = useState(read)
  const current = (term && prefs[term]) || EMPTY

  const update = useCallback(
    (change: (p: TermPrefs) => TermPrefs) => {
      if (!term) return
      setPrefs((all) => {
        const next = { ...all, [term]: change(all[term] ?? EMPTY) }
        write(next)
        return next
      })
    },
    [term],
  )

  const toggleKey = useCallback(
    (key: string) =>
      update((p) => ({ ...p, keys: p.keys.includes(key) ? p.keys.filter((k) => k !== key) : [...p.keys, key] })),
    [update],
  )

  const include = useCallback(
    (id: string) => update((p) => (p.included.includes(id) ? p : { ...p, included: [...p.included, id] })),
    [update],
  )

  return { keys: current.keys, included: current.included, toggleKey, include }
}
