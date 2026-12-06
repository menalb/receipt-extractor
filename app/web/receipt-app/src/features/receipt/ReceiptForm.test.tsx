import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ReceiptDetails } from '@/api/types'
import { details } from '@/test/fixtures'
import { renderRoute } from '@/test/render'
import { ReceiptForm } from './ReceiptForm'

function setup(receipt: ReceiptDetails = details()) {
  const onSave = vi.fn<(r: ReceiptDetails) => Promise<void>>().mockResolvedValue()
  const utils = renderRoute(<ReceiptForm receipt={receipt} onSave={onSave} />, {
    extraRoutes: [{ path: '/elsewhere', element: <p>Elsewhere</p> }],
  })
  return { ...utils, onSave, user: userEvent.setup() }
}

describe('ReceiptForm', () => {
  it('shows the receipt and confirms when the items add up to the total', () => {
    setup()
    expect(screen.getByLabelText('Day')).toHaveValue('2026-11-05')
    expect(screen.getByLabelText('Name')).toHaveValue('Bar Centrale')
    expect(screen.getByLabelText('Item 2 name')).toHaveValue('Brioche')
    expect(screen.getByText(/Items add up to/)).toHaveClass('text-emerald-700')
  })

  it('flags a total that differs from the items', async () => {
    const { user } = setup()
    await user.clear(screen.getByLabelText('Total (€)'))
    await user.type(screen.getByLabelText('Total (€)'), '5')
    expect(screen.getByText(/Items add up to/)).toHaveClass('text-amber-700')
    expect(screen.getByText(/difference/)).toBeInTheDocument()
  })

  it('adds and removes items, adds tags, and saves the API shape', async () => {
    const { user, onSave } = setup()

    await user.click(screen.getByRole('button', { name: 'Remove item 1' }))
    await user.click(screen.getByRole('button', { name: /Add item/ }))
    await user.type(screen.getByLabelText('Item 2 name'), 'Water')
    await user.type(screen.getByLabelText('Item 2 price'), '1')
    await user.click(screen.getByRole('button', { name: /shop/i, pressed: false }))
    await user.click(screen.getByRole('button', { name: /Save/ }))

    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    const saved = onSave.mock.calls[0][0]
    expect(saved.items).toEqual([
      { name: 'Brioche', vat: 10, price: 2 },
      { name: 'Water', vat: 0, price: 1 },
    ])
    expect(saved.tags).toEqual(['bar', 'shop'])
    expect(saved).toMatchObject({ id: 'r-1', job_id: 'job-1', total: 3.5 })
  })

  it('toggles quick-pick tags and adds or removes other tags as chips', async () => {
    const { user, onSave } = setup(details({ tags: ['bar', 'work'] }))
    expect(screen.getByRole('button', { name: /bar/i, pressed: true })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /bar/i, pressed: true }))
    await user.click(screen.getByRole('button', { name: 'Remove tag work' }))
    await user.type(screen.getByLabelText('Add a tag'), 'Gifts{Enter}')
    expect(screen.getByRole('button', { name: 'Remove tag gifts' })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(onSave.mock.calls[0][0].tags).toEqual(['gifts']))
  })

  it('exports from the ⋯ menu', async () => {
    const { user } = setup()
    await user.click(screen.getByRole('button', { name: 'More actions' }))
    expect(screen.getByRole('menuitem', { name: /Export to Excel/ })).toBeInTheDocument()
  })

  it('edits notes inline', async () => {
    const { user, onSave } = setup()
    await user.type(screen.getByLabelText('Notes'), 'Work lunch')
    await user.click(screen.getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(onSave.mock.calls[0][0].notes).toBe('Work lunch'))
  })

  it('does not save without a day', async () => {
    const { user, onSave } = setup()
    await user.clear(screen.getByLabelText('Day'))
    await user.click(screen.getByRole('button', { name: /Save/ }))
    expect(await screen.findByText('Day is required')).toBeInTheDocument()
    expect(screen.getByLabelText('Day')).toHaveAccessibleDescription('Day is required')
    expect(onSave).not.toHaveBeenCalled()
  })

  it('asks before navigating away with unsaved changes', async () => {
    const { user, router } = setup()
    await user.type(screen.getByLabelText('Name'), ' 2')

    void router.navigate('/elsewhere')
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Discard unsaved changes?')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(router.state.location.pathname).toBe('/')

    void router.navigate('/elsewhere')
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/elsewhere'))
  })

  it('shows "Unsaved changes" next to Save after an edit, and clears it once saved', async () => {
    const { user, onSave } = setup()
    expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument()

    await user.clear(screen.getByLabelText('Item 2 price'))
    await user.type(screen.getByLabelText('Item 2 price'), '9.99')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByText('Unsaved changes')).not.toBeInTheDocument())
  })

  it('lets you leave freely once saved', async () => {
    const { user, router } = setup()
    await user.type(screen.getByLabelText('Name'), ' 2')
    await user.click(screen.getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: /Save/ })).toBeEnabled())

    await router.navigate('/elsewhere')
    expect(router.state.location.pathname).toBe('/elsewhere')
  })
})
