import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, type ApiClient } from './client'
import type { PresignedUrlResponse, ReceiptDetails, ReceiptResponse, ReceiptsResponse, ReceiptSummary } from './types'
import { useApi } from './useApi'
import type { DayRange } from '@/lib/receipts'

export const receiptKeys = {
  all: ['receipts'] as const,
  list: (range: DayRange) => ['receipts', 'list', range.from, range.to] as const,
  detail: (id: string) => ['receipts', 'detail', id] as const,
  image: (id: string) => ['receipts', 'image', id] as const,
}

/** Receipts in a day range. `keepPrevious` keeps showing the last result while a new range loads. */
export function useReceipts(range: DayRange, { keepPrevious = false } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: receiptKeys.list(range),
    queryFn: async () => {
      const params = new URLSearchParams({ from: range.from, to: range.to })
      const result = await api.get<ReceiptsResponse>(`receipts?${params}`)
      return result?.receipts ?? []
    },
    placeholderData: keepPrevious ? keepPreviousData : undefined,
  })
}

export function useReceipt(id: string | undefined) {
  const api = useApi()
  return useQuery({
    queryKey: receiptKeys.detail(id ?? ''),
    queryFn: async () => (await api.get<ReceiptResponse>(`receipts/receipt/${encodeURIComponent(id!)}`)).receipt,
    enabled: !!id,
  })
}

export function useUpdateReceipt() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (receipt: ReceiptDetails) =>
      api.put(`receipts/receipt/${encodeURIComponent(receipt.id)}`, receipt),
    onSuccess: (_, receipt) => {
      queryClient.setQueryData(receiptKeys.detail(receipt.id), receipt)
      return queryClient.invalidateQueries({ queryKey: [...receiptKeys.all, 'list'] })
    },
  })
}

export function useRegisterReceipt() {
  const api = useApi()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (receipt: ReceiptDetails) => api.post('receipts', receipt),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...receiptKeys.all, 'list'] }),
  })
}

/**
 * Deletes optimistically: the receipt leaves every cached list at once (the delete Lambda can take
 * seconds on a cold start), and comes back if the API call fails.
 */
export function useDeleteReceipt() {
  const api = useApi()
  const queryClient = useQueryClient()
  const lists = { queryKey: [...receiptKeys.all, 'list'] }
  return useMutation({
    mutationFn: (id: string) => api.delete(`receipts/receipt/${encodeURIComponent(id)}`),
    onMutate: async (id) => {
      await queryClient.cancelQueries(lists)
      const previous = queryClient.getQueriesData<ReceiptSummary[]>(lists)
      queryClient.setQueriesData<ReceiptSummary[]>(lists, (old) => old?.filter((r) => r.id !== id))
      return { previous }
    },
    onError: (_error, _id, context) => {
      for (const [key, data] of context?.previous ?? []) queryClient.setQueryData(key, data)
    },
    onSuccess: (_, id) => queryClient.removeQueries({ queryKey: receiptKeys.detail(id) }),
    onSettled: () => queryClient.invalidateQueries(lists),
  })
}

/** Presigned URL of the receipt's thumbnail, or null when it has no image. */
export function useReceiptImageUrl(id: string, enabled: boolean) {
  const api = useApi()
  return useQuery({
    queryKey: receiptKeys.image(id),
    queryFn: async () => {
      try {
        return (await api.get<PresignedUrlResponse>(`upload-receipt/${encodeURIComponent(id)}`)).UploadURL
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null
        throw e
      }
    },
    enabled,
    // The URL is presigned for 15 minutes; refetch well before it expires.
    staleTime: 10 * 60 * 1000,
  })
}

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024
export const UPLOAD_TYPES = ['image/jpeg', 'image/png']

/**
 * Asks the Images API for a presigned S3 PUT URL and uploads the photo straight to S3; the S3
 * event then starts the analyzer. The URL is signed for Content-Type image/jpeg, so that header
 * must be sent as-is.
 */
export async function uploadReceiptImage(api: ApiClient, file: File) {
  if (!UPLOAD_TYPES.includes(file.type)) {
    throw new Error('Please choose a JPEG or PNG photo')
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new Error('The photo is larger than 10 MB')
  }

  const { Key, UploadURL } = await api.get<PresignedUrlResponse>('upload-receipt')
  const response = await fetch(UploadURL, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: file,
  })
  if (!response.ok) {
    throw new Error(`Upload failed (${response.status})`)
  }
  return Key
}
