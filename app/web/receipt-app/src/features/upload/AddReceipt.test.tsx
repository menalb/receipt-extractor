import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderRoute, watchForProcessedReceipts } from '@/test/render'
import { API, server } from '@/test/server'
import { AddReceipt } from './AddReceipt'

const S3 = 'https://bucket.s3.test/user/abc.jpeg?X-Amz-Signature=sig'

function mockUpload() {
  const uploads: { type: string | null; size: number }[] = []
  server.use(
    http.get(`${API}/upload-receipt`, () => HttpResponse.json({ Key: 'user/abc.jpeg', UploadURL: S3 })),
    http.put('https://bucket.s3.test/user/abc.jpeg', async ({ request }) => {
      uploads.push({ type: request.headers.get('Content-Type'), size: (await request.arrayBuffer()).byteLength })
      return new HttpResponse(null, { status: 200 })
    }),
  )
  return uploads
}

const jpeg = () => new File(['jpegbytes'], 'r.jpg', { type: 'image/jpeg' })

/** Phone width: the media query used for the desktop layout stops matching. */
function onPhone() {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('AddReceipt on desktop', () => {
  it('uploads the photo to the presigned URL as image/jpeg and starts listening for the result', async () => {
    const uploads = mockUpload()
    const user = userEvent.setup()
    renderRoute(<AddReceipt />)

    await user.click(screen.getByRole('button', { name: /Add receipt/ }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Take photo/ })).not.toBeInTheDocument()
    await user.upload(screen.getByLabelText('Receipt photo'), jpeg())

    expect(await screen.findByRole('status')).toHaveTextContent(/being processed/)
    expect(uploads).toEqual([{ type: 'image/jpeg', size: 9 }])
    expect(watchForProcessedReceipts).toHaveBeenCalled()
  })

  it('rejects files that are not JPEG or PNG without calling the API', async () => {
    const user = userEvent.setup({ applyAccept: false })
    renderRoute(<AddReceipt />)
    await user.click(screen.getByRole('button', { name: /Add receipt/ }))
    await user.upload(screen.getByLabelText('Receipt photo'), new File(['gif'], 'r.gif', { type: 'image/gif' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('JPEG or PNG')
  })

  it('offers manual entry', async () => {
    const user = userEvent.setup()
    renderRoute(<AddReceipt />)
    await user.click(screen.getByRole('button', { name: /Add receipt/ }))
    expect(screen.getByRole('link', { name: /Enter manually/ })).toHaveAttribute('href', '/register-receipt')
  })
})

describe('AddReceipt on the phone', () => {
  it('opens a sheet with the camera first, gallery and manual entry', async () => {
    onPhone()
    const user = userEvent.setup()
    renderRoute(<AddReceipt />)
    await user.click(screen.getByRole('button', { name: /Add receipt/ }))

    // Focus moves into the sheet instead of staying on the + behind it (WCAG 2.4.3).
    await waitFor(() => expect(document.activeElement?.closest('[data-slot="drawer-content"]')).not.toBeNull())

    const options = screen.getAllByRole('button').filter((b) => b.closest('[data-slot="drawer-content"]'))
    expect(options.map((b) => b.textContent)).toEqual(['Take photo', 'Choose from gallery'])
    expect(screen.getByLabelText('Receipt photo from camera')).toHaveAttribute('capture', 'environment')
    expect(screen.getByRole('link', { name: /Enter manually/ })).toHaveAttribute('href', '/register-receipt')
  })

  it('uploads a camera photo, then can start over for another one', async () => {
    onPhone()
    const uploads = mockUpload()
    const user = userEvent.setup()
    renderRoute(<AddReceipt />)
    await user.click(screen.getByRole('button', { name: /Add receipt/ }))
    await user.upload(screen.getByLabelText('Receipt photo from camera'), jpeg())

    expect(await screen.findByRole('status')).toHaveTextContent(/Uploaded/)
    expect(uploads).toHaveLength(1)

    await user.click(screen.getByRole('button', { name: /Add another/ }))
    expect(screen.getByRole('button', { name: /Take photo/ })).toBeInTheDocument()
  })
})
