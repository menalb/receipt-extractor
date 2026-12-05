import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { describe, expect, it } from 'vitest'
import { renderRoute, watchForProcessedReceipts } from '@/test/render'
import { API, server } from '@/test/server'
import { AddReceiptDialog } from './AddReceiptDialog'

const S3 = 'https://bucket.s3.test/user/abc.jpeg?X-Amz-Signature=sig'

describe('AddReceiptDialog', () => {
  it('uploads the photo to the presigned URL as image/jpeg and starts listening for the result', async () => {
    let uploaded: { type: string | null; size: number } | undefined
    server.use(
      http.get(`${API}/upload-receipt`, () => HttpResponse.json({ Key: 'user/abc.jpeg', UploadURL: S3 })),
      http.put('https://bucket.s3.test/user/abc.jpeg', async ({ request }) => {
        uploaded = { type: request.headers.get('Content-Type'), size: (await request.arrayBuffer()).byteLength }
        return new HttpResponse(null, { status: 200 })
      }),
    )
    const user = userEvent.setup()
    renderRoute(<AddReceiptDialog />)

    await user.click(screen.getByRole('button', { name: /Add receipt/ }))
    await user.upload(screen.getByLabelText('Receipt photo'), new File(['jpegbytes'], 'r.jpg', { type: 'image/jpeg' }))

    expect(await screen.findByRole('status')).toHaveTextContent(/being processed/)
    expect(uploaded).toEqual({ type: 'image/jpeg', size: 9 })
    expect(watchForProcessedReceipts).toHaveBeenCalled()
  })

  it('rejects files that are not JPEG or PNG without calling the API', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderRoute(<AddReceiptDialog />)
    await user.click(screen.getByRole('button', { name: /Add receipt/ }))
    await user.upload(screen.getByLabelText('Receipt photo'), new File(['gif'], 'r.gif', { type: 'image/gif' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('JPEG or PNG')
  })

  it('offers manual entry', async () => {
    const user = userEvent.setup()
    renderRoute(<AddReceiptDialog />)
    await user.click(screen.getByRole('button', { name: /Add receipt/ }))
    expect(screen.getByRole('link', { name: /Fill in manually/ })).toHaveAttribute('href', '/register-receipt')
  })
})
