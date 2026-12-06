import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { details } from '@/test/fixtures'
import { renderRoute } from '@/test/render'
import { API, server } from '@/test/server'
import { ReceiptEditor } from './ReceiptEditor'

function mockApi({ photo }: { photo: boolean }) {
  const deleted: string[] = []
  const photoRequests: string[] = []
  server.use(
    http.get(`${API}/receipts/receipt/:id`, ({ params }) => HttpResponse.json({ receipt: details({ id: String(params.id) }) })),
    http.get(`${API}/upload-receipt/:id`, ({ params }) => {
      photoRequests.push(String(params.id))
      return photo
        ? HttpResponse.json({ Key: 'k', UploadURL: 'https://bucket.s3.test/thumb.jpeg' })
        : new HttpResponse(null, { status: 404 })
    }),
    http.delete(`${API}/receipts/receipt/:id`, ({ params }) => {
      deleted.push(String(params.id))
      return new HttpResponse(null, { status: 200 })
    }),
  )
  return { deleted, photoRequests }
}

describe('ReceiptEditor', () => {
  it('shows the shop, date and total in the title, with the photo tile when there is one', async () => {
    mockApi({ photo: true })
    renderRoute(<ReceiptEditor receiptId="r-1" onDeleted={() => {}} />)
    expect(await screen.findByRole('heading', { name: 'Bar Centrale' })).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: 'Show photo' })).toBeInTheDocument()
  })

  it('has no photo tile when the receipt has no photo', async () => {
    const { photoRequests } = mockApi({ photo: false })
    renderRoute(<ReceiptEditor receiptId="r-1" onDeleted={() => {}} />)
    await screen.findByRole('heading', { name: 'Bar Centrale' })
    await waitFor(() => expect(photoRequests).toEqual(['r-1']))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByRole('button', { name: 'Show photo' })).not.toBeInTheDocument()
  })

  it('returns focus to the ⋯ button when the delete dialog is cancelled (WCAG 2.4.3)', async () => {
    mockApi({ photo: false })
    const user = userEvent.setup()
    renderRoute(<ReceiptEditor receiptId="r-1" onDeleted={() => {}} />)

    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: /Delete receipt/ }))
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))

    await waitFor(() => expect(screen.getByRole('button', { name: 'More actions' })).toHaveFocus())
  })

  it('announces loading as a status', async () => {
    mockApi({ photo: false })
    renderRoute(<ReceiptEditor receiptId="r-1" onDeleted={() => {}} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading receipt…')
    await screen.findByRole('heading', { name: 'Bar Centrale' })
  })

  it('deletes from the ⋯ menu after confirming', async () => {
    const { deleted } = mockApi({ photo: false })
    const onDeleted = vi.fn()
    const user = userEvent.setup()
    renderRoute(<ReceiptEditor receiptId="r-1" onDeleted={onDeleted} />)

    await user.click(await screen.findByRole('button', { name: 'More actions' }))
    await user.click(screen.getByRole('menuitem', { name: /Delete receipt/ }))
    await user.click(await screen.findByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(onDeleted).toHaveBeenCalled())
    expect(deleted).toEqual(['r-1'])
  })
})
