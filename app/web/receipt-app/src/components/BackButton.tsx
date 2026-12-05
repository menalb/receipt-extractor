import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router'
import { Button } from '@/components/ui/button'

/**
 * Back to where you came from (keeping that page's month and filters). Opened from a direct link,
 * there's no in-app history, so it goes to `fallback` instead.
 */
export function BackButton({ fallback = '/receipts' }: { fallback?: string }) {
  const navigate = useNavigate()
  const location = useLocation()
  const hasHistory = location.key !== 'default'

  return (
    <Button
      type="button"
      className="rounded-full"
      onClick={() => (hasHistory ? navigate(-1) : navigate(fallback, { viewTransition: true }))}
    >
      <ArrowLeft aria-hidden />
      Back
    </Button>
  )
}
