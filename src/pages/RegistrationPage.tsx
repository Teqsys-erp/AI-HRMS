import { useState, type FormEvent } from 'react'
import {
  ArrowRight,
  BriefcaseBusiness,
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Sparkles,
  UserRound,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  registerAccount,
  RegistrationApiError,
} from '../services/registration'
import ThemeToggleButton from '../components/ThemeToggleButton'

type RegistrationErrors = {
  fullName?: string
  username?: string
  email?: string
  password?: string
  confirmPassword?: string
  acceptTerms?: string
}

function RegistrationPage() {
  const [fullName, setFullName] = useState('')
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<RegistrationErrors>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  const validate = () => {
    const nextErrors: RegistrationErrors = {}
    if (fullName.trim().length < 2) {
      nextErrors.fullName = 'Enter your full name.'
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,49}$/.test(username.trim())) {
      nextErrors.username =
        'Use 3-50 letters, numbers, dots, underscores or hyphens.'
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) {
      nextErrors.email = 'Enter a valid email address.'
    }
    if (
      password.length < 10 ||
      !/[a-z]/.test(password) ||
      !/[A-Z]/.test(password) ||
      !/\d/.test(password) ||
      !/[^A-Za-z0-9]/.test(password)
    ) {
      nextErrors.password =
        'Use 10+ characters with uppercase, lowercase, number and symbol.'
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = 'Confirm your password.'
    } else if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match.'
    }
    if (!acceptTerms) {
      nextErrors.acceptTerms =
        'Accept the Terms and Privacy Policy to continue.'
    }
    setErrors(nextErrors)
    return Object.keys(nextErrors).length === 0
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setServerError(null)
    setSuccess(null)
    if (!validate()) return

    setSubmitting(true)
    try {
      const result = await registerAccount({
        fullName: fullName.trim(),
        username: username.trim(),
        email: email.trim(),
        password,
        confirmPassword,
        acceptTerms,
      })
      setSuccess(`${result.status}. You can now sign in.`)
    } catch (error) {
      setServerError(
        error instanceof RegistrationApiError
          ? error.message
          : 'Unable to create your account.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="app-content relative min-h-screen overflow-hidden bg-[#f6f7fb]">
      <ThemeToggleButton className="public-auth-theme-toggle" />
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 12% 12%, rgba(120,103,226,.13), transparent 26%), radial-gradient(circle at 88% 82%, rgba(67,97,238,.11), transparent 28%)',
        }}
      />

      <div className="relative mx-auto grid min-h-screen max-w-[1440px] lg:grid-cols-[1.08fr_0.92fr]">
        <section className="relative hidden overflow-hidden bg-[linear-gradient(145deg,#111a3a_0%,#1d2d66_58%,#5d4eb2_100%)] p-12 text-white lg:flex lg:flex-col lg:justify-between xl:p-16">
          <div aria-hidden="true" className="absolute -right-24 top-16 size-72 rounded-full border border-white/10" />
          <div aria-hidden="true" className="absolute -bottom-24 -left-20 size-80 rounded-full border border-white/10" />

          <Link to="/" className="relative z-10 flex items-center gap-3" aria-label="AI-HRMS home">
            <span className="grid size-11 place-items-center rounded-[14px] bg-white text-indigo-700 shadow-xl">
              <BriefcaseBusiness size={21} />
            </span>
            <div>
              <p className="text-lg font-semibold tracking-tight">AI-HRMS</p>
              <p className="mt-0.5 text-xs text-indigo-200">People & talent platform</p>
            </div>
          </Link>

          <div className="relative z-10 max-w-[590px]">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-indigo-100">
              <Sparkles size={13} />
              Join AI-HRMS
            </span>
            <h1 className="mt-7 text-[54px] font-semibold leading-[1.07] tracking-[-0.055em] xl:text-[62px]">
              Create your
              <span className="block text-indigo-200">AI-HRMS account</span>
            </h1>
            <p className="mt-6 max-w-[520px] text-[15px] leading-7 text-indigo-100/78">
              Build your professional profile and access people-first recruitment experiences.
            </p>
          </div>

          <p className="relative z-10 text-xs text-indigo-200/70">
            Secure account creation
          </p>
        </section>

        <section className="flex min-h-screen items-center justify-center px-5 py-8 sm:px-10 lg:px-12 xl:px-16">
          <div className="w-full max-w-[520px] rounded-[24px] border border-white bg-white/95 p-6 shadow-[0_24px_70px_rgba(24,35,82,0.12)] backdrop-blur-xl sm:p-8">
            <Link
              to="/"
              className="mb-7 flex items-center gap-3 lg:hidden"
              aria-label="AI-HRMS home"
            >
              <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-md">
                <BriefcaseBusiness size={19} />
              </span>
              <div>
                <p className="text-base font-semibold text-slate-950">AI-HRMS</p>
                <p className="text-[11px] text-slate-500">People & talent platform</p>
              </div>
            </Link>

            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-indigo-600">
              Create account
            </p>
            <h2 className="mt-2 text-[30px] font-semibold leading-tight tracking-[-0.04em] text-slate-950">
              Start with AI-HRMS
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Register for a secure candidate account.
            </p>

            {serverError && (
              <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                {serverError}
              </div>
            )}
            {success && (
              <div role="status" className="mt-5 flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
                <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-emerald-600 text-white">
                  <Check size={13} />
                </span>
                <span>{success}</span>
              </div>
            )}

            <form className="mt-6 space-y-4" onSubmit={(event) => void handleSubmit(event)} noValidate>
              <RegistrationField
                id="full-name"
                label="Full name"
                icon={<UserRound size={17} />}
                value={fullName}
                placeholder="Enter your full name"
                onChange={(value) => {
                  setFullName(value)
                  setErrors((current) => ({ ...current, fullName: undefined }))
                }}
                error={errors.fullName}
              />

              <div className="grid gap-4 sm:grid-cols-2">
                <RegistrationField
                  id="username"
                  label="Username"
                  icon={<UserRound size={17} />}
                  value={username}
                  placeholder="Choose a username"
                  onChange={(value) => {
                    setUsername(value)
                    setErrors((current) => ({ ...current, username: undefined }))
                  }}
                  error={errors.username}
                  autoCapitalize="none"
                />
                <RegistrationField
                  id="registration-email"
                  label="Email address"
                  icon={<Mail size={17} />}
                  value={email}
                  placeholder="name@company.com"
                  type="email"
                  onChange={(value) => {
                    setEmail(value)
                    setErrors((current) => ({ ...current, email: undefined }))
                  }}
                  error={errors.email}
                  autoCapitalize="none"
                />
              </div>

              <PasswordField
                id="registration-password"
                label="Password"
                value={password}
                visible={showPassword}
                onToggle={() => setShowPassword((visible) => !visible)}
                onChange={(value) => {
                  setPassword(value)
                  setErrors((current) => ({ ...current, password: undefined }))
                }}
                error={errors.password}
              />

              <PasswordField
                id="confirm-password"
                label="Confirm password"
                value={confirmPassword}
                visible={showConfirmPassword}
                onToggle={() => setShowConfirmPassword((visible) => !visible)}
                onChange={(value) => {
                  setConfirmPassword(value)
                  setErrors((current) => ({ ...current, confirmPassword: undefined }))
                }}
                error={errors.confirmPassword}
              />

              <label className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(event) => {
                    setAcceptTerms(event.target.checked)
                    setErrors((current) => ({ ...current, acceptTerms: undefined }))
                  }}
                  className="mt-0.5 size-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <span className="text-xs leading-5 text-slate-600">
                  I accept the Terms of Service and Privacy Policy.
                </span>
              </label>
              {errors.acceptTerms && (
                <p className="text-xs text-red-600">{errors.acceptTerms}</p>
              )}

              <button
                type="submit"
                disabled={submitting || Boolean(success)}
                className="group flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 text-sm font-semibold text-white shadow-[0_12px_25px_rgba(79,70,229,.20)] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:translate-y-0 disabled:opacity-70"
              >
                {submitting ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin" />
                    Creating account…
                  </>
                ) : success ? (
                  'Account created'
                ) : (
                  <>
                    Create Account
                    <ArrowRight size={16} />
                  </>
                )}
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-slate-500">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-800">
                Sign in
              </Link>
            </p>
          </div>
        </section>
      </div>
    </main>
  )
}

type RegistrationFieldProps = {
  id: string
  label: string
  icon: React.ReactNode
  value: string
  placeholder: string
  type?: string
  autoCapitalize?: string
  onChange: (value: string) => void
  error?: string
}

function RegistrationField({
  id,
  label,
  icon,
  value,
  placeholder,
  type = 'text',
  autoCapitalize,
  onChange,
  error,
}: RegistrationFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-xs font-semibold text-slate-700">
        {label}
      </label>
      <div className="relative">
        <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400">
          {icon}
        </span>
        <input
          id={id}
          type={type}
          autoCapitalize={autoCapitalize}
          autoComplete={type === 'email' ? 'email' : 'username'}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          className={`h-12 w-full rounded-xl border bg-slate-50/70 pl-11 pr-4 text-sm text-slate-900 outline-none transition focus:bg-white focus:ring-4 ${
            error
              ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
              : 'border-slate-200 focus:border-indigo-400 focus:ring-indigo-100'
          }`}
        />
      </div>
      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  )
}

type PasswordFieldProps = {
  id: string
  label: string
  value: string
  visible: boolean
  onToggle: () => void
  onChange: (value: string) => void
  error?: string
}

function PasswordField({
  id,
  label,
  value,
  visible,
  onToggle,
  onChange,
  error,
}: PasswordFieldProps) {
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-xs font-semibold text-slate-700">
        {label}
      </label>
      <div className="relative">
        <LockKeyhole
          size={17}
          className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          autoComplete="new-password"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={label === 'Password' ? 'Create a strong password' : 'Repeat your password'}
          aria-invalid={Boolean(error)}
          className={`h-12 w-full rounded-xl border bg-slate-50/70 pl-11 pr-12 text-sm text-slate-900 outline-none transition focus:bg-white focus:ring-4 ${
            error
              ? 'border-red-300 focus:border-red-400 focus:ring-red-100'
              : 'border-slate-200 focus:border-indigo-400 focus:ring-indigo-100'
          }`}
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute inset-y-0 right-0 grid w-12 place-items-center text-slate-400 hover:text-slate-700 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-indigo-300"
          aria-label={visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </div>
      {error && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </div>
  )
}

export default RegistrationPage
