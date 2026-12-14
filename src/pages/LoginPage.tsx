import { useEffect, useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BriefcaseBusiness,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
  UserRound,
  UsersRound,
} from 'lucide-react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/useAuth'
import { AuthApiError } from '../services/auth'
import ThemeToggleButton from '../components/ThemeToggleButton'

const REMEMBERED_IDENTIFIER_KEY = 'hrms.remembered-identifier'

function LoginPage() {
  const { session, loading, signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [identifier, setIdentifier] = useState(
    () => window.localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) ?? '',
  )
  const [rememberMe, setRememberMe] = useState(
    () => window.localStorage.getItem(REMEMBERED_IDENTIFIER_KEY) !== null,
  )
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({})
  const [loginError, setLoginError] = useState<string | null>(null)

  useEffect(() => {
    if (session?.authenticated) {
      const from = (location.state as { from?: string } | null)?.from
      navigate(from && from !== '/login' ? from : '/hr-dashboard', { replace: true })
    }
  }, [location.state, navigate, session])

  if (loading) {
    return (
      <main className="app-content flex min-h-screen items-center justify-center bg-[#fbfaff] text-sm text-slate-500">
        <span className="mr-3 size-4 animate-spin rounded-full border-2 border-violet-200 border-t-violet-600" />
        Checking your secure session…
      </main>
    )
  }

  if (session?.authenticated) return <Navigate to="/hr-dashboard" replace />

  const validate = () => {
    const nextErrors: { identifier?: string; password?: string } = {}
    if (!identifier.trim()) nextErrors.identifier = 'Email or username is required.'
    if (!password) nextErrors.password = 'Password is required.'
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setLoginError(null)
    if (!validate()) return

    if (rememberMe) {
      window.localStorage.setItem(REMEMBERED_IDENTIFIER_KEY, identifier.trim())
    } else {
      window.localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY)
    }

    setSubmitting(true)
    try {
      await signIn(identifier.trim(), password)
      const from = (location.state as { from?: string } | null)?.from
      navigate(from && from !== '/login' ? from : '/hr-dashboard', { replace: true })
    } catch (error) {
      setLoginError(
        error instanceof AuthApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Unable to sign in. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="app-content relative min-h-screen overflow-hidden bg-[#fbfaff] text-slate-900">
      <ThemeToggleButton className="public-auth-theme-toggle" />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-36 top-24 size-[28rem] rounded-full bg-violet-200/30 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-36 bottom-0 size-[30rem] rounded-full bg-fuchsia-100/50 blur-3xl"
      />

      <div className="relative mx-auto grid min-h-screen max-w-[1600px] lg:grid-cols-[1.08fr_0.92fr]">
        <section className="relative flex min-h-[640px] flex-col overflow-hidden px-6 py-7 sm:px-10 sm:py-9 lg:min-h-screen lg:px-14 xl:px-24">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-20 top-28 size-72 rounded-full border border-violet-200/50"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-8 top-44 size-48 rounded-full border border-violet-200/40"
          />

          <Link
            to="/"
            className="relative z-10 flex w-fit items-center gap-3"
            aria-label="HRMS home"
          >
            <span className="grid size-12 place-items-center rounded-[17px] bg-gradient-to-br from-[#6539E8] to-[#9855F5] text-white shadow-lg shadow-violet-300/50">
              <span className="text-[26px] font-bold leading-none tracking-tight">P</span>
            </span>
            <span>
              <span className="block text-lg font-bold tracking-tight text-[#17152d]">
                HRMS
              </span>
              <span className="mt-0.5 block text-xs font-medium text-slate-500">
                Smarter People. Stronger Business.
              </span>
            </span>
          </Link>

          <div className="relative z-10 mt-16 max-w-[650px] sm:mt-20 lg:my-auto lg:mt-12">
            <span className="inline-flex items-center gap-2 rounded-full border border-violet-100 bg-white/80 px-3.5 py-2 text-[10px] font-bold uppercase tracking-[0.16em] text-[#7549df] shadow-sm">
              <Sparkles size={14} aria-hidden="true" />
              Intelligent people operations
            </span>
            <h1 className="mt-7 text-[43px] font-semibold leading-[1.08] tracking-[-0.055em] text-[#17152d] sm:text-[55px] xl:text-[62px]">
              <span className="block">Welcome Back!</span>
              <span className="mt-1 block">Let&apos;s Build</span>
              <span className="block bg-gradient-to-r from-[#6539E8] to-[#9855F5] bg-clip-text text-transparent">
                Better Teams
              </span>
              <span className="block">Together</span>
            </h1>
            <p className="mt-5 max-w-[520px] text-sm leading-7 text-slate-600 sm:text-[15px]">
              Sign in to access your intelligent HR dashboard and continue building
              amazing teams.
            </p>

            <div className="mt-7 flex flex-wrap gap-2.5">
              <span className="inline-flex items-center gap-2 rounded-xl border border-violet-100 bg-white/75 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">
                <Sparkles size={15} className="text-[#8052e7]" aria-hidden="true" />
                AI-powered insights
              </span>
              <span className="inline-flex items-center gap-2 rounded-xl border border-violet-100 bg-white/75 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">
                <UsersRound size={15} className="text-[#8052e7]" aria-hidden="true" />
                Connected teams
              </span>
              <span className="inline-flex items-center gap-2 rounded-xl border border-violet-100 bg-white/75 px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm">
                <ShieldCheck size={15} className="text-[#8052e7]" aria-hidden="true" />
                Secure HR workflows
              </span>
            </div>
          </div>

          <div
            aria-label="Illustrative HR dashboard preview"
            className="relative z-10 mt-10 hidden max-w-[610px] rounded-[22px] border border-violet-100/90 bg-white/85 p-4 shadow-[0_20px_60px_rgba(80,54,151,0.10)] backdrop-blur-md sm:block lg:mt-8"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <span className="grid size-8 place-items-center rounded-lg bg-violet-50 text-violet-700">
                  <BriefcaseBusiness size={15} aria-hidden="true" />
                </span>
                <div>
                  <p className="text-xs font-bold text-slate-800">People dashboard</p>
                  <p className="mt-0.5 text-[10px] text-slate-400">A clearer view of your team</p>
                </div>
              </div>
              <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[9px] font-semibold text-emerald-700">
                Dashboard preview
              </span>
            </div>
            <div className="mt-3 grid grid-cols-[1.35fr_0.9fr] gap-3">
              <div className="rounded-xl bg-[#faf9ff] p-3">
                <p className="text-[10px] font-semibold text-slate-600">Hiring pipeline</p>
                <div
                  aria-hidden="true"
                  className="mt-3 flex h-[68px] items-end gap-2"
                >
                  <span className="h-[38%] flex-1 rounded-t-md bg-violet-200" />
                  <span className="h-[58%] flex-1 rounded-t-md bg-violet-300" />
                  <span className="h-[46%] flex-1 rounded-t-md bg-violet-400" />
                  <span className="h-[78%] flex-1 rounded-t-md bg-[#8052e7]" />
                  <span className="h-[64%] flex-1 rounded-t-md bg-[#a67af3]" />
                  <span className="h-[90%] flex-1 rounded-t-md bg-[#6539E8]" />
                </div>
                <div aria-hidden="true" className="mt-2 h-px bg-slate-200" />
              </div>
              <div className="flex flex-col justify-between gap-2">
                <div className="rounded-xl border border-slate-100 bg-white p-3">
                  <p className="text-[9px] font-medium text-slate-400">Team growth</p>
                  <div aria-hidden="true" className="mt-2 flex items-center gap-1">
                    <span className="h-1.5 w-8 rounded-full bg-violet-200" />
                    <span className="h-1.5 w-12 rounded-full bg-violet-300" />
                    <span className="h-1.5 w-10 rounded-full bg-[#9855F5]" />
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-white p-3">
                  <p className="text-[9px] font-medium text-slate-400">People insights</p>
                  <div aria-hidden="true" className="mt-2 flex gap-1.5">
                    <span className="size-4 rounded-full bg-violet-100" />
                    <span className="size-4 rounded-full bg-fuchsia-100" />
                    <span className="size-4 rounded-full bg-indigo-100" />
                    <span className="size-4 rounded-full bg-emerald-100" />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <p className="relative z-10 mt-8 text-[10px] font-medium text-slate-400">
            HRMS · Your people, moving forward.
          </p>
        </section>

        <section className="flex min-h-[680px] items-center justify-center bg-white/70 px-5 py-10 sm:px-10 lg:min-h-screen lg:bg-white lg:px-12 xl:px-20">
          <div className="w-full max-w-[460px] rounded-[28px] border border-violet-50 bg-white p-6 shadow-[0_24px_80px_rgba(39,26,82,0.10)] sm:p-9">
            <div className="mb-8">
              <span className="inline-flex size-12 items-center justify-center rounded-2xl bg-violet-50 text-[#7549df]">
                <LockKeyhole size={21} aria-hidden="true" />
              </span>
              <h2 className="mt-6 text-[32px] font-semibold leading-tight tracking-[-0.045em] text-[#17152d]">
                Sign In
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Welcome back! Please enter your credentials to access your account.
              </p>
            </div>

            {loginError && (
              <div
                role="alert"
                className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-5 text-red-700"
              >
                {loginError}
              </div>
            )}

            <form
              className="space-y-5"
              onSubmit={(event) => void handleSubmit(event)}
              noValidate
            >
              <div>
                <label
                  htmlFor="identifier"
                  className="mb-2 block text-xs font-semibold text-slate-700"
                >
                  Email or Username
                </label>
                <div className="relative">
                  <UserRound
                    size={17}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="identifier"
                    type="text"
                    autoComplete="username"
                    value={identifier}
                    onChange={(event) => {
                      const nextIdentifier = event.target.value
                      setIdentifier(nextIdentifier)
                      setErrors((current) => ({ ...current, identifier: undefined }))
                      if (rememberMe) {
                        if (nextIdentifier.trim()) {
                          window.localStorage.setItem(
                            REMEMBERED_IDENTIFIER_KEY,
                            nextIdentifier.trim(),
                          )
                        } else {
                          window.localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY)
                        }
                      }
                    }}
                    className={`h-[52px] w-full rounded-xl border bg-[#fbfaff] pl-11 pr-4 text-sm text-slate-900 outline-none transition duration-200 placeholder:text-slate-400 focus:bg-white focus:ring-4 ${
                      errors.identifier
                        ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
                        : 'border-slate-200 focus:border-[#8c65ed] focus:ring-violet-100'
                    }`}
                    placeholder="name@company.com"
                    aria-invalid={Boolean(errors.identifier)}
                    aria-describedby={errors.identifier ? 'identifier-error' : undefined}
                  />
                </div>
                {errors.identifier && (
                  <p id="identifier-error" className="mt-1.5 text-xs text-red-600">
                    {errors.identifier}
                  </p>
                )}
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="password"
                    className="text-xs font-semibold text-slate-700"
                  >
                    Password
                  </label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-semibold text-[#7549df] transition hover:text-[#552bc5] hover:underline"
                  >
                    Forgot Password?
                  </Link>
                </div>
                <div className="relative">
                  <LockKeyhole
                    size={17}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value)
                      setErrors((current) => ({ ...current, password: undefined }))
                    }}
                    className={`h-[52px] w-full rounded-xl border bg-[#fbfaff] pl-11 pr-12 text-sm text-slate-900 outline-none transition duration-200 placeholder:text-slate-400 focus:bg-white focus:ring-4 ${
                      errors.password
                        ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
                        : 'border-slate-200 focus:border-[#8c65ed] focus:ring-violet-100'
                    }`}
                    placeholder="Enter your password"
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? 'password-error' : undefined}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-xl text-slate-400 transition hover:text-[#7549df] focus:outline-none focus:ring-2 focus:ring-inset focus:ring-violet-300"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {errors.password && (
                  <p id="password-error" className="mt-1.5 text-xs text-red-600">
                    {errors.password}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between pt-0.5">
                <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(event) => {
                      const shouldRemember = event.target.checked
                      setRememberMe(shouldRemember)
                      if (shouldRemember && identifier.trim()) {
                        window.localStorage.setItem(
                          REMEMBERED_IDENTIFIER_KEY,
                          identifier.trim(),
                        )
                      } else if (!shouldRemember) {
                        window.localStorage.removeItem(REMEMBERED_IDENTIFIER_KEY)
                      }
                    }}
                    className="size-4 rounded border-slate-300 accent-[#7549df] focus:ring-2 focus:ring-violet-300"
                  />
                  Remember Me
                </label>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="group flex h-[54px] w-full items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#6539E8] to-[#9855F5] text-sm font-semibold text-white shadow-[0_14px_28px_rgba(110,64,222,0.24)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_34px_rgba(110,64,222,0.30)] disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-70 focus:outline-none focus:ring-4 focus:ring-violet-200"
              >
                {submitting ? (
                  <>
                    <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                    Signing in…
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight
                      size={17}
                      aria-hidden="true"
                      className="transition-transform group-hover:translate-x-1"
                    />
                  </>
                )}
              </button>
            </form>

            <div className="mt-7 flex items-center justify-center gap-2 text-center text-[11px] text-slate-400">
              <ShieldCheck size={14} className="text-emerald-600" aria-hidden="true" />
              Your sign-in is protected by secure HRMS authentication.
            </div>
          </div>
        </section>
      </div>
    </main>
  )
}

export default LoginPage
