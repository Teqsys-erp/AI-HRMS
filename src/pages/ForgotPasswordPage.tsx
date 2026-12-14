import { ArrowLeft, KeyRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import ThemeToggleButton from '../components/ThemeToggleButton'

function ForgotPasswordPage() {
  return (
    <main className="app-content relative flex min-h-screen items-center justify-center bg-slate-50 px-5 py-10">
      <ThemeToggleButton className="public-auth-theme-toggle" />
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm">
        <span className="grid size-11 place-items-center rounded-xl bg-indigo-50 text-indigo-700">
          <KeyRound size={20} />
        </span>
        <h1 className="mt-5 text-2xl font-semibold text-slate-950">
          Password recovery
        </h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          Password reset is not available through the existing authentication API.
          Contact your HR administrator to reset your account.
        </p>
        <Link
          to="/login"
          className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          <ArrowLeft size={16} />
          Back to sign in
        </Link>
      </section>
    </main>
  )
}

export default ForgotPasswordPage
