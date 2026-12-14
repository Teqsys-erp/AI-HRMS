import { ArrowLeft } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'

type BackButtonProps = {
  fallbackTo: string
  label?: string
  home?: boolean
}

function BackButton({
  fallbackTo,
  label = 'Back',
  home = false,
}: BackButtonProps) {
  const navigate = useNavigate()
  const location = useLocation()

  const handleBack = () => {
    if (home) {
      navigate('/', { replace: true })
      return
    }

    const historyState: unknown = window.history.state
    const historyIndex =
      typeof historyState === 'object' &&
      historyState !== null &&
      'idx' in historyState &&
      typeof historyState.idx === 'number'
        ? historyState.idx
        : 0
    if (historyIndex > 0) {
      navigate(-1)
      return
    }
    if (location.pathname !== fallbackTo) {
      navigate(fallbackTo, { replace: true })
    }
  }

  return (
    <button
      type="button"
      onClick={handleBack}
      aria-label={home ? 'Back to homepage' : label}
      className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition hover:border-indigo-200 hover:text-indigo-700"
    >
      <ArrowLeft size={16} aria-hidden="true" />
      {label}
    </button>
  )
}

export default BackButton
