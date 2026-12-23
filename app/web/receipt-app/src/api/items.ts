import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ItemPricesResponse, ItemSearchResponse } from './types'
import { useApi } from './useApi'
import { normaliseItemName } from '@/lib/prices'

export const itemKeys = {
  search: (term: string) => ['items', 'search', term] as const,
  prices: (keys: string[]) => ['items', 'prices', ...keys] as const,
}

/** The user's distinct item spellings containing `q` (needs at least 2 characters after normalising). */
export function useItemSearch(q: string) {
  const api = useApi()
  const term = normaliseItemName(q)
  return useQuery({
    queryKey: itemKeys.search(term),
    queryFn: async () => (await api.get<ItemSearchResponse>(`items/search?${new URLSearchParams({ q: term })}`)).spellings,
    enabled: term.length >= 2,
    placeholderData: keepPreviousData,
  })
}

/** Every receipt line with one of these spellings, oldest first. Keys go as repeated params: a key can contain commas. */
export function useItemPrices(keys: string[]) {
  const api = useApi()
  const sorted = [...keys].sort()
  return useQuery({
    queryKey: itemKeys.prices(sorted),
    queryFn: async () => {
      const params = new URLSearchParams(sorted.map((key) => ['key', key]))
      return (await api.get<ItemPricesResponse>(`items/prices?${params}`)).lines
    },
    enabled: sorted.length > 0,
    placeholderData: keepPreviousData,
  })
}
