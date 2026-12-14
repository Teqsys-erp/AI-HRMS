import { useRef, useState, type FormEvent } from 'react'
import { ArrowRight, FileUp, LoaderCircle, ShieldCheck } from 'lucide-react'
import type { CandidateApplication } from '../services/careers'

const MAX_RESUME_SIZE = 200 * 1024 * 1024

type CandidateApplicationValues = Omit<
  CandidateApplication,
  'consent' | 'resume'
>

type CandidateApplicationFormProps = {
  title: string
  description: string
  pending: boolean
  error?: string | null
  submitLabel: string
  consentText?: string
  onSubmit: (application: CandidateApplication) => Promise<void>
  onCancel?: () => void
}

const initialValues: CandidateApplicationValues = {
  full_name: '',
  email: '',
  mobile: '',
  alternate_phone_number: '',
  date_of_birth: '',
  gender: '',
  marital_status: '',
  address: '',
  education: '',
  experience_years: '',
  current_location: '',
  skills: '',
  cover_letter: '',
}

const educationOptions = [
  'SSC / 10th Pass',
  'HSC / 12th Pass',
  'B.E',
  'ITI',
  'Diploma',
  'Graduate',
  'Post Graduate',
  'Doctorate / Ph.D.',
  'Professional Certification',
]

function CandidateApplicationForm({
  title,
  description,
  pending,
  error,
  submitLabel,
  consentText = 'I consent to the processing of my application information, including AI-assisted assessment, for recruitment purposes.',
  onSubmit,
  onCancel,
}: CandidateApplicationFormProps) {
  const [values, setValues] = useState(initialValues)
  const [consentAccepted, setConsentAccepted] = useState(false)
  const [resume, setResume] = useState<File | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)
  const submissionInProgress = useRef(false)

  const updateValue = (field: keyof CandidateApplicationValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }))
    setValidationError(null)
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (pending || submissionInProgress.current) return
    const fullName = values.full_name.trim()
    const email = values.email.trim()
    const mobile = values.mobile.trim()
    if (fullName.split(/\s+/).length < 2) {
      setValidationError('Enter both a first and last name.')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setValidationError('Enter a valid email address.')
      return
    }
    if (!/^\+?[0-9][0-9 .()\-]{6,19}$/.test(mobile)) {
      setValidationError('Enter a valid mobile number.')
      return
    }
    if (!consentAccepted) {
      setValidationError('Consent is required to submit an application.')
      return
    }
    if (!values.date_of_birth) {
      setValidationError('Date of birth is required.')
      return
    }
    if (values.date_of_birth >= new Date().toISOString().slice(0, 10)) {
      setValidationError('Date of birth must be in the past.')
      return
    }
    if (!values.gender) {
      setValidationError('Gender is required.')
      return
    }
    if (!values.marital_status) {
      setValidationError('Marital status is required.')
      return
    }
    if (!resume) {
      setValidationError('Choose a resume file before submitting.')
      return
    }

    const extension = resume.name.split('.').pop()?.toLowerCase()
    if (!['pdf', 'doc', 'docx'].includes(extension ?? '')) {
      setValidationError('Upload a PDF, DOC, or DOCX resume.')
      return
    }
    if (resume.size > MAX_RESUME_SIZE) {
      setValidationError('Resume files must be 200 MB or smaller.')
      return
    }

    setValidationError(null)
    submissionInProgress.current = true
    try {
      await onSubmit({ ...values, consent: consentAccepted, resume })
    } finally {
      submissionInProgress.current = false
    }
  }

  return (
    <form
      className="career-application-form rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7"
      onSubmit={(event) => void submit(event)}
    >
      <div className="career-application-heading flex items-start justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-indigo-600">
            Candidate application
          </span>
          <h3 className="mt-2 text-lg font-bold text-slate-900">{title}</h3>
          <p className="mt-1 text-sm leading-6 text-slate-500">{description}</p>
        </div>
        <ShieldCheck className="mt-1 shrink-0 text-indigo-600" size={22} aria-hidden="true" />
      </div>

      {(validationError || error) && (
        <p className="career-application-error mt-4" role="alert">
          {validationError ?? error}
        </p>
      )}

      <div className="career-application-grid mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="block text-xs font-semibold text-slate-700">
          Full Name *
          <input
            required
            minLength={2}
            maxLength={140}
            value={values.full_name}
            onChange={(event) => updateValue('full_name', event.target.value)}
            autoComplete="name"
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Email Address *
          <input
            type="email"
            required
            maxLength={254}
            value={values.email}
            onChange={(event) => updateValue('email', event.target.value)}
            autoComplete="email"
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Mobile Number *
          <input
            type="tel"
            required
            minLength={7}
            maxLength={20}
            value={values.mobile}
            onChange={(event) => updateValue('mobile', event.target.value)}
            autoComplete="tel"
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Alternate Contact Number
          <input
            type="tel"
            maxLength={20}
            value={values.alternate_phone_number}
            onChange={(event) => updateValue('alternate_phone_number', event.target.value)}
            autoComplete="tel"
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Date of Birth *
          <input
            type="date"
            required
            max={new Date().toISOString().slice(0, 10)}
            value={values.date_of_birth ?? ''}
            onChange={(event) => updateValue('date_of_birth', event.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Gender *
          <select
            required
            value={values.gender}
            onChange={(event) => updateValue('gender', event.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          >
            <option value="">Prefer not to specify</option>
            <option>Male</option>
            <option>Female</option>
            <option>Other</option>
            <option value="Perfer not to say">Prefer not to say</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Marital Status *
          <select
            required
            value={values.marital_status}
            onChange={(event) => updateValue('marital_status', event.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          >
            <option value="">Not provided</option>
            <option>Single</option>
            <option>Married</option>
            <option>Divorced</option>
            <option>Widowed</option>
            <option value="Perfer not to say">Prefer not to say</option>
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Educational Qualification
          <select
            value={values.education}
            onChange={(event) => updateValue('education', event.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          >
            <option value="">Select qualification</option>
            {educationOptions.map((option) => <option key={option}>{option}</option>)}
          </select>
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Experience (years)
          <input
            type="number"
            min="0"
            max="99"
            step="0.01"
            value={values.experience_years}
            onChange={(event) => updateValue('experience_years', event.target.value)}
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="block text-xs font-semibold text-slate-700">
          Current Location
          <input
            maxLength={140}
            value={values.current_location}
            onChange={(event) => updateValue('current_location', event.target.value)}
            autoComplete="address-level2"
            className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="career-application-span block text-xs font-semibold text-slate-700">
          Address
          <textarea
            maxLength={500}
            rows={2}
            value={values.address}
            onChange={(event) => updateValue('address', event.target.value)}
            autoComplete="street-address"
            className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="career-application-span block text-xs font-semibold text-slate-700">
          Skills
          <textarea
            maxLength={3000}
            rows={3}
            value={values.skills}
            onChange={(event) => updateValue('skills', event.target.value)}
            placeholder="List relevant skills, separated by commas"
            className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="career-application-span block text-xs font-semibold text-slate-700">
          Cover Letter
          <textarea
            maxLength={5000}
            rows={4}
            value={values.cover_letter}
            onChange={(event) => updateValue('cover_letter', event.target.value)}
            placeholder="Tell us what interests the candidate about this role (optional)"
            className="mt-1.5 w-full resize-y rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </label>
        <label className="career-application-span block text-xs font-semibold text-slate-700">
          Resume *
          <span className="career-file-input mt-1.5 flex min-h-11 items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-white px-3 py-2 text-slate-600">
            <FileUp size={16} aria-hidden="true" />
            <input
              type="file"
              required
              accept=".pdf,.doc,.docx,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={(event) => {
                setResume(event.target.files?.[0] ?? null)
                setValidationError(null)
              }}
              className="min-w-0 flex-1 text-xs"
            />
          </span>
          <small className="mt-1 block text-[11px] font-normal text-slate-500">
            PDF, DOC, or DOCX; maximum 200 MB. Resume access is restricted to authorized HR users.
          </small>
        </label>
        <label className="career-consent career-application-span flex items-start gap-2 text-xs font-normal leading-5 text-slate-600">
          <input
            type="checkbox"
            required
            checked={consentAccepted}
            onChange={(event) => setConsentAccepted(event.target.checked)}
            className="mt-1 accent-indigo-600"
          />
          <span>
            {consentText}
          </span>
        </label>
      </div>

      <div className="career-application-footer mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <ShieldCheck size={15} aria-hidden="true" />
          Resume files are stored privately and linked to this job opening.
        </p>
        <div className="flex items-center gap-2">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              disabled={pending}
              className="min-h-10 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={pending}
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending
              ? <><LoaderCircle size={15} className="career-spin" /> Submitting…</>
              : <>{submitLabel} <ArrowRight size={15} /></>}
          </button>
        </div>
      </div>
    </form>
  )
}

export default CandidateApplicationForm
