import { useMemo, useState } from 'react'
import {
  BookOpen,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Search,
} from 'lucide-react'
import BackButton from '../components/BackButton'

type Availability = 'Available' | 'Partial' | 'Pending'

type HelpArticle = {
  category: string
  title: string
  availability: Availability
  summary: string
  steps: string[]
  note?: string
}

const articles: HelpArticle[] = [
  {
    category: 'Dashboard',
    title: 'Dashboard overview',
    availability: 'Partial',
    summary: 'The HR dashboard summarizes active jobs, total applications, shortlisted candidates, and other live recruitment data when the connected HR service is available.',
    steps: [
      'Open Dashboard from the sidebar to review available recruitment totals.',
      'Use the date range and search controls to narrow the displayed activity.',
      'Open a job or candidate workflow to review its underlying records.',
    ],
    note: 'Some totals are unavailable when the source API does not provide them; unavailable values are not estimated.',
  },
  {
    category: 'Recruitment',
    title: 'Create and manage recruitment jobs',
    availability: 'Available',
    summary: 'Recruitment opens the complete Job Postings listing, backed by the existing Frappe Job Opening integration.',
    steps: [
      'Choose New Job Posting and complete the job details.',
      'Save as a draft while the posting is being prepared.',
      'Publish when the posting is ready to accept applications.',
      'Use the job actions to edit, inspect, close, or manage an existing posting.',
    ],
    note: 'Publishing and saving require an authorized HR account and an available Frappe/BFF connection.',
  },
  {
    category: 'Job Postings',
    title: 'Job postings and recruitment criteria',
    availability: 'Available',
    summary: 'The Job Postings page lists the connected openings and provides creation, editing, publishing, and AI criteria controls.',
    steps: [
      'Open a posting to see its details and applications for that job.',
      'Use the AI Recruitment & Assessment Configuration section to set supported screening criteria.',
      'Review the posting status to distinguish drafts, open postings, and closed jobs.',
    ],
    note: 'Only records returned by the existing job-opening API are displayed.',
  },
  {
    category: 'Applications',
    title: 'Review candidate applications',
    availability: 'Available',
    summary: 'Application and candidate detail views display information returned by the existing application and recruitment APIs.',
    steps: [
      'Open an application from its job posting or the application list.',
      'Review available contact, education, experience, resume, and application status fields.',
      'Use the candidate profile link to inspect available screening and interview information.',
    ],
    note: 'Missing source fields are shown as unavailable; the UI does not fill them with sample data.',
  },
  {
    category: 'AI Screening',
    title: 'Resume screening',
    availability: 'Available',
    summary: 'The recruitment workflow exposes resume matching results and configured screening criteria for eligible records.',
    steps: [
      'Set the resume score threshold and job-specific requirements in the posting configuration.',
      'Review returned resume scores and analysis in the recruitment workflow.',
      'Use the workflow evidence when making the final HR decision.',
    ],
    note: 'The AI service must return a real workflow result for screening details to appear.',
  },
  {
    category: 'Online Assessment',
    title: 'Candidate assessment flow',
    availability: 'Available',
    summary: 'The candidate assessment flow supports configured MCQ/aptitude and coding stages, with scores and passing thresholds returned by the assessment service.',
    steps: [
      'Configure supported question counts and passing thresholds for the job.',
      'Eligible candidates complete the assessment through their candidate assessment link.',
      'Review the returned assessment scores and eligibility in the recruitment workflow.',
    ],
    note: 'This guide does not imply that a candidate has completed an assessment; completion is shown only when returned by the service.',
  },
  {
    category: 'AI Interview',
    title: 'AI interview management',
    availability: 'Available',
    summary: 'Authorized HR users can review eligible candidates and use the existing interview workflow and evaluation data.',
    steps: [
      'Review the eligible candidate list and the configured assessment gates.',
      'Start or schedule an interview using the available workflow actions.',
      'The candidate completes the AI interview conversation through the private interview flow.',
      'Review the returned transcript, evaluation, score, and recommendation.',
    ],
    note: 'HR retains final hiring authority; AI recommendations do not automatically approve a candidate.',
  },
  {
    category: 'Shortlisted Candidates',
    title: 'Shortlist review and HR decision',
    availability: 'Available',
    summary: 'Shortlisted candidates are displayed from the recruitment pipeline for human review.',
    steps: [
      'Review the candidate’s available resume, assessment, and interview evidence.',
      'Record the final accept or reject decision using the existing HR decision action.',
      'Check the workflow for the decision status returned by the service.',
    ],
  },
  {
    category: 'Background Verification',
    title: 'Background verification records',
    availability: 'Partial',
    summary: 'The page can show HR-approved candidates from the live recruitment pipeline.',
    steps: [
      'Open Background Verification to see the available HR-approved candidate list.',
      'Use the displayed job and HR decision details to identify the relevant candidate.',
    ],
    note: 'Verification documents, progress, results, and HR review actions are pending a connected backend workflow.',
  },
  {
    category: 'Applicants Offer',
    title: 'Applicant offer management',
    availability: 'Partial',
    summary: 'The page can show HR-approved candidates from the live recruitment pipeline.',
    steps: [
      'Review the approved candidate and job details shown on the page.',
      'Do not treat HR approval as an issued offer.',
    ],
    note: 'Offer creation, approval, delivery, acceptance/rejection status, and offer notifications are pending backend support. No offer email is sent from this page.',
  },
  {
    category: 'Candidates',
    title: 'Candidate profiles',
    availability: 'Available',
    summary: 'Candidate profiles are assembled from the selected application and any matching recruitment workflow record.',
    steps: [
      'Open a candidate from the relevant job’s applicant list.',
      'Review personal, professional, application, resume, and AI fields that the APIs provide.',
      'Use the profile’s back control to return to the selected job details.',
    ],
  },
  {
    category: 'Settings',
    title: 'Theme and notification preferences',
    availability: 'Partial',
    summary: 'Theme selection is available from the top navigation. Notification preferences are not yet a server-managed setting.',
    steps: [
      'Open the sun/moon control and choose Light Mode or Dark Mode.',
      'The selected theme is saved in this browser and restored on the next visit.',
      'Open the Bell to review detected recruitment activity and manage its read state.',
    ],
    note: 'Notifications are polled from available application and workflow records and stored locally. Server-side preferences, cross-device sync, and push delivery are pending.',
  },
]

const frequentlyAskedQuestions = [
  {
    question: 'Why is a dashboard value unavailable?',
    answer: 'The connected service may not provide that metric or may be temporarily unavailable. The dashboard does not estimate missing values.',
  },
  {
    question: 'Does the AI make the final hiring decision?',
    answer: 'No. The AI provides screening and interview evidence; authorized HR users record the final decision.',
  },
  {
    question: 'Are background verification and offers fully integrated?',
    answer: 'No. Candidate lists may be available, but verification and offer lifecycle features are marked partial until their backend workflows are connected.',
  },
  {
    question: 'Will the Bell send email or push notifications?',
    answer: 'No. The current Bell checks available recruitment records while the application is open. Server-side notification delivery is pending.',
  },
]

function HelpCenterPage() {
  const [query, setQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState(articles[0].category)

  const visibleArticles = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    if (!normalizedQuery) return articles
    return articles.filter((article) =>
      [
        article.category,
        article.title,
        article.summary,
        ...article.steps,
        article.note ?? '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(normalizedQuery),
    )
  }, [query])

  const selectedArticle =
    visibleArticles.find((article) => article.category === selectedCategory) ??
    visibleArticles[0]

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-7">
        <div className="flex items-start gap-3">
          <BackButton fallbackTo="/hr-dashboard" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo-600">
              AI-HRMS
            </p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
              Help Center
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Guides to current features, with unavailable integrations clearly identified.
            </p>
          </div>
        </div>
        <label className="relative block w-full sm:max-w-sm">
          <span className="sr-only">Search help articles</span>
          <Search
            size={17}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search help articles..."
            aria-label="Search help articles"
            className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-sm text-slate-800 outline-none transition focus:border-indigo-300 focus:bg-white focus:ring-4 focus:ring-indigo-100"
          />
        </label>
      </header>

      <div className="grid gap-5 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav
          aria-label="Help categories"
          className="app-scrollbar flex gap-2 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-3 lg:block lg:space-y-1 lg:overflow-visible lg:p-3"
        >
          {visibleArticles.map((article) => (
            <button
              key={article.category}
              type="button"
              onClick={() => setSelectedCategory(article.category)}
              aria-current={selectedArticle?.category === article.category ? 'page' : undefined}
              className={`flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-left text-xs font-semibold transition lg:w-full ${
                selectedArticle?.category === article.category
                  ? 'bg-indigo-50 text-indigo-800'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <BookOpen size={15} className="shrink-0" aria-hidden="true" />
              {article.category}
            </button>
          ))}
          {visibleArticles.length === 0 && (
            <p className="px-3 py-2 text-xs text-slate-500">No matching categories.</p>
          )}
        </nav>

        <div className="min-w-0 space-y-5">
          {selectedArticle ? (
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-indigo-600">
                    {selectedArticle.category}
                  </p>
                  <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
                    {selectedArticle.title}
                  </h2>
                </div>
                <AvailabilityBadge availability={selectedArticle.availability} />
              </div>
              <p className="mt-4 text-sm leading-6 text-slate-600">
                {selectedArticle.summary}
              </p>
              <h3 className="mt-6 text-sm font-bold text-slate-900">
                {selectedArticle.availability === 'Pending'
                  ? 'Current status'
                  : 'How to use it'}
              </h3>
              <ol className="mt-3 space-y-3">
                {selectedArticle.steps.map((step, index) => (
                  <li key={step} className="flex items-start gap-3 text-sm leading-6 text-slate-600">
                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-indigo-50 text-[10px] font-bold text-indigo-700">
                      {index + 1}
                    </span>
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              {selectedArticle.note && (
                <p className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
                  {selectedArticle.note}
                </p>
              )}
            </article>
          ) : (
            <section className="rounded-2xl border border-slate-200 bg-white px-5 py-12 text-center shadow-sm">
              <CircleHelp className="mx-auto text-slate-400" size={24} />
              <h2 className="mt-3 text-sm font-semibold text-slate-800">No articles found</h2>
              <p className="mt-1 text-xs text-slate-500">
                Try another search term or clear your search.
              </p>
            </section>
          )}

          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
            <div className="flex items-center gap-2">
              <CircleHelp className="text-indigo-600" size={18} />
              <h2 className="text-base font-bold text-slate-900">Frequently asked questions</h2>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {frequentlyAskedQuestions.map((item) => (
                <details key={item.question} className="group py-3">
                  <summary className="cursor-pointer list-none text-sm font-semibold text-slate-800 marker:hidden">
                    <span className="flex items-center justify-between gap-3">
                      {item.question}
                      <span className="text-indigo-600 transition group-open:rotate-45">+</span>
                    </span>
                  </summary>
                  <p className="mt-2 pr-6 text-sm leading-6 text-slate-600">{item.answer}</p>
                </details>
              ))}
            </div>
          </section>

          <p className="flex items-start gap-2 text-[11px] leading-5 text-slate-500">
            <Clock3 size={14} className="mt-0.5 shrink-0" />
            Help articles describe the current frontend and connected APIs. Items marked
            Partial or Pending require backend support before their workflows are available.
          </p>
        </div>
      </div>
    </div>
  )
}

function AvailabilityBadge({ availability }: { availability: Availability }) {
  const style = {
    Available: 'bg-emerald-50 text-emerald-800',
    Partial: 'bg-amber-50 text-amber-800',
    Pending: 'bg-slate-100 text-slate-600',
  }[availability]
  const Icon = availability === 'Available' ? CheckCircle2 : Clock3
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold ${style}`}>
      <Icon size={12} aria-hidden="true" />
      {availability}
    </span>
  )
}

export default HelpCenterPage
