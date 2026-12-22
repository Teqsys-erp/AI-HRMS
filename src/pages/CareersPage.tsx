import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock3,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import CandidateApplicationForm from '../components/CandidateApplicationForm'
import ThemeToggleButton from '../components/ThemeToggleButton'
import {
  CareersApiError,
  fetchCareerJob,
  fetchCareerJobs,
  submitCareerApplication,
  type CandidateApplication,
  type CareerJobDetails,
  type CareerJobSummary,
} from '../services/careers'
import './CareersPage.css'

const months = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function formatPostedDate(value?: string) {
  if (!value) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) return value

  const year = match[1]
  const month = Number(match[2])
  const day = Number(match[3])
  if (!year || month < 1 || month > 12 || day < 1 || day > 31) return value

  return `${months[month - 1]} ${day}, ${year}`
}

type DescriptionSections = {
  overview: string
  responsibilities: string
  qualifications: string
  skills: string
}

function parseDescriptionSections(description?: string): DescriptionSections {
  const sections: DescriptionSections = {
    overview: '',
    responsibilities: '',
    qualifications: '',
    skills: '',
  }
  if (!description) return sections

  const headingMap: Record<string, keyof DescriptionSections | null> = {
    'job overview': 'overview',
    'about the role': 'overview',
    'key responsibilities': 'responsibilities',
    responsibilities: 'responsibilities',
    'required qualifications': 'qualifications',
    'education requirements': 'qualifications',
    'additional requirements': 'qualifications',
    'required skills': 'skills',
    'preferred qualifications': null,
    'preferred skills': null,
    'what we offer': null,
    'approved what we offer': null,
    'job title': null,
  }
  let currentSection: keyof DescriptionSections | null = null
  const sectionLines: Record<keyof DescriptionSections, string[]> = {
    overview: [],
    responsibilities: [],
    qualifications: [],
    skills: [],
  }

  for (const line of description.split(/\r?\n/)) {
    const normalizedHeading = line.trim().replace(/:$/, '').toLocaleLowerCase()
    if (Object.hasOwn(headingMap, normalizedHeading)) {
      currentSection = headingMap[normalizedHeading]
      continue
    }
    if (currentSection && line.trim()) sectionLines[currentSection].push(line.trim())
  }

  for (const key of Object.keys(sections) as (keyof DescriptionSections)[]) {
    sections[key] = sectionLines[key].join('\n')
  }
  return sections
}

function salaryLabel(job: CareerJobDetails): string | null {
  if (!job.publishSalaryRange) return null
  const lower = job.salaryMin
  const upper = job.salaryMax
  if (lower === undefined && upper === undefined) return null
  const currency = job.currency ? `${job.currency} ` : ''
  const range = lower === undefined
    ? `Up to ${currency}${upper?.toLocaleString()}`
    : upper === undefined
      ? `${currency}${lower.toLocaleString()}+`
      : `${currency}${lower.toLocaleString()} – ${currency}${upper.toLocaleString()}`
  return `${range}${job.salaryPer ? ` / ${job.salaryPer.toLocaleLowerCase()}` : ''}`
}

function CareersPage() {
  const [jobs, setJobs] = useState<CareerJobSummary[]>([])
  const [jobsLoading, setJobsLoading] = useState(true)
  const [jobsError, setJobsError] = useState<string | null>(null)
  const [reloadJobs, setReloadJobs] = useState(0)
  const [search, setSearch] = useState('')
  const [department, setDepartment] = useState('')
  const [location, setLocation] = useState('')
  const [employmentType, setEmploymentType] = useState('')
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null)
  const [selectedJob, setSelectedJob] = useState<CareerJobDetails | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [reloadDetail, setReloadDetail] = useState(0)
  const [applicationOpen, setApplicationOpen] = useState(false)
  const [applicationError, setApplicationError] = useState<string | null>(null)
  const [applicationPending, setApplicationPending] = useState(false)
  const [applicationSuccess, setApplicationSuccess] = useState(false)
  const [applicationAlreadyExists, setApplicationAlreadyExists] = useState(false)
  const [applicationWorkflowMessage, setApplicationWorkflowMessage] = useState('')
  const [submittedApplicantId, setSubmittedApplicantId] = useState('')
  const [applicationKey, setApplicationKey] = useState(() => crypto.randomUUID())
  const applicationFormRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()

    fetchCareerJobs(controller.signal)
      .then((loadedJobs) => {
        if (!controller.signal.aborted) setJobs(loadedJobs)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setJobs([])
        setJobsError(
          error instanceof CareersApiError
            ? error.message
            : 'Live job listings are temporarily unavailable.',
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setJobsLoading(false)
      })

    return () => controller.abort()
  }, [reloadJobs])

  useEffect(() => {
    if (!selectedJobId) return

    const controller = new AbortController()

    fetchCareerJob(selectedJobId, controller.signal)
      .then((job) => {
        if (!controller.signal.aborted) setSelectedJob(job)
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setDetailError(
          error instanceof CareersApiError
            ? error.message
            : 'Unable to load this job opening.',
        )
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false)
      })

    return () => controller.abort()
  }, [reloadDetail, selectedJobId])

  useEffect(() => {
    if (!applicationOpen || !selectedJob) return
    const frame = requestAnimationFrame(() => {
      applicationFormRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [applicationOpen, selectedJob])

  const departments = useMemo(
    () =>
      [...new Set(jobs.map((job) => job.department).filter(isPresent))].sort(),
    [jobs],
  )
  const locations = useMemo(
    () => [...new Set(jobs.map((job) => job.location).filter(isPresent))].sort(),
    [jobs],
  )
  const employmentTypes = useMemo(
    () =>
      [...new Set(jobs.map((job) => job.employmentType).filter(isPresent))].sort(),
    [jobs],
  )
  const filteredJobs = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return jobs.filter((job) => {
      const searchableFields = [
        job.title,
        job.company,
        job.designation,
        job.description,
        job.department,
        job.location,
        job.experience,
        job.employmentType,
      ]
      const matchesSearch =
        !query ||
        searchableFields
          .filter(isPresent)
          .join(' ')
          .toLocaleLowerCase()
          .includes(query)

      return (
        matchesSearch &&
        (!department || job.department === department) &&
        (!location || job.location === location) &&
        (!employmentType || job.employmentType === employmentType)
      )
    })
  }, [department, employmentType, jobs, location, search])

  const resetFilters = () => {
    setSearch('')
    setDepartment('')
    setLocation('')
    setEmploymentType('')
  }

  const retryJobs = () => {
    setJobsLoading(true)
    setJobsError(null)
    setReloadJobs((value) => value + 1)
  }

  const retryDetail = () => {
    setDetailLoading(true)
    setDetailError(null)
    setReloadDetail((value) => value + 1)
  }

  const openJobDetails = (jobId: string) => {
    setSelectedJob(null)
    setDetailError(null)
    setDetailLoading(true)
    setSelectedJobId(jobId)
  }

  const openApplication = (jobId: string) => {
    setApplicationError(null)
    setApplicationSuccess(false)
    setApplicationAlreadyExists(false)
    setApplicationWorkflowMessage('')
    setSubmittedApplicantId('')
    setApplicationKey(crypto.randomUUID())
    setApplicationOpen(true)
    if (selectedJobId !== jobId) openJobDetails(jobId)
  }

  const closeJobDetails = () => {
    setSelectedJobId(null)
    setSelectedJob(null)
    setDetailError(null)
    setDetailLoading(false)
    setApplicationOpen(false)
    setApplicationSuccess(false)
    setApplicationAlreadyExists(false)
    setApplicationError(null)
  }

  const submitApplication = async (application: CandidateApplication) => {
    if (!selectedJob) {
      setApplicationError('Choose a job opening before submitting.')
      return
    }

    const key = applicationKey || crypto.randomUUID()
    setApplicationKey(key)
    setApplicationError(null)
    setApplicationPending(true)
    try {
      const receipt = await submitCareerApplication(selectedJob.id, application, key)
      setApplicationAlreadyExists(receipt.applicationStatus === 'existing')
      setApplicationWorkflowMessage(receipt.aiWorkflowMessage)
      setSubmittedApplicantId(receipt.applicantId)
      setApplicationSuccess(true)
    } catch (caught: unknown) {
      setApplicationError(
        caught instanceof CareersApiError
          ? caught.message
          : 'Your application could not be submitted. Please try again.',
      )
    } finally {
      setApplicationPending(false)
    }
  }

  const resultsLabel = jobsLoading
    ? 'Loading live listings'
    : jobsError
      ? 'Listings unavailable'
      : jobs.length === 0
        ? 'No published roles'
        : `${filteredJobs.length} ${filteredJobs.length === 1 ? 'role' : 'roles'} found`
  const descriptionSections = parseDescriptionSections(selectedJob?.description)
  const selectedJobSalary = selectedJob ? salaryLabel(selectedJob) : null

  return (
    <div className="careers-page">
      <header className="careers-header">
        <div className="careers-header-inner">
          <Link className="careers-brand" to="/" aria-label="AI-HRMS home">
            <span className="careers-brand-mark" aria-hidden="true">
              <BriefcaseBusiness size={19} />
            </span>
            <span>AI-HRMS</span>
          </Link>
          <nav className="careers-nav" aria-label="Public navigation">
            <Link to="/">Home</Link>
            <a href="/#features">Features</a>
            <a href="/#solutions">Solutions</a>
            <Link className="is-active" to="/careers" aria-current="page">
              Careers
            </Link>
            <a href="/#about">About</a>
            <a href="/#contact">Contact</a>
          </nav>
          <ThemeToggleButton className="careers-theme-toggle" />
          <Link className="careers-sign-in" to="/login">
            Sign in <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      <main>
        <section className="careers-hero">
          <div className="careers-hero-glow careers-hero-glow-one" />
          <div className="careers-hero-glow careers-hero-glow-two" />
          <div className="careers-container careers-hero-content">
            <span className="careers-eyebrow">
              <Sparkles size={14} /> Make an impact with us
            </span>
            <h1>Explore Career Opportunities</h1>
            <p>
              Find a role where your perspective matters and your work helps
              create a more people-centered future.
            </p>
            <a className="careers-scroll-link" href="#open-roles">
              Explore open roles <ArrowRight size={15} />
            </a>
            <div className="careers-hero-note">
              <span><Users size={15} /></span>
              People-first work starts with people like you.
            </div>
          </div>
        </section>

        <section className="careers-listing-section" id="open-roles">
          <div className="careers-container">
            {selectedJobId ? (
              <div className="career-detail">
                <button
                  type="button"
                  className="career-back-button"
                  onClick={closeJobDetails}
                >
                  <ArrowLeft size={16} /> Back to opportunities
                </button>
                {detailLoading && (
                  <div className="careers-empty-state" role="status">
                    <div className="careers-empty-icon"><BriefcaseBusiness size={23} /></div>
                    <h3>Loading job details</h3>
                    <p>Checking that this opening is still published and open.</p>
                  </div>
                )}
                {detailError && (
                  <div className="careers-empty-state" role="alert">
                    <div className="careers-empty-icon"><BriefcaseBusiness size={23} /></div>
                    <h3>Job details unavailable</h3>
                    <p>{detailError}</p>
                    <button
                      type="button"
                      className="careers-detail-button"
                      onClick={retryDetail}
                    >
                      Try again
                    </button>
                  </div>
                )}
                {selectedJob && (
                  <div className="career-detail-card">
                    <div className="career-detail-heading">
                      <div>
                        <span className="career-detail-kicker">
                          {selectedJob.department ?? selectedJob.company}
                        </span>
                        <h2>{selectedJob.title}</h2>
                        <div className="career-job-meta">
                          <span><BriefcaseBusiness size={15} />{selectedJob.company}</span>
                          {selectedJob.designation && (
                            <span><Users size={15} />{selectedJob.designation}</span>
                          )}
                          {selectedJob.location && (
                            <span><MapPin size={15} />{selectedJob.location}</span>
                          )}
                          {selectedJob.employmentType && (
                            <span><Clock3 size={15} />{selectedJob.employmentType}</span>
                          )}
                          {selectedJob.experience && (
                            <span><Clock3 size={15} />{selectedJob.experience}</span>
                          )}
                          {selectedJobSalary && (
                            <span><BriefcaseBusiness size={15} />{selectedJobSalary}</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="careers-apply-button"
                        onClick={() => applicationOpen
                          ? setApplicationOpen(false)
                          : openApplication(selectedJob.id)}
                      >
                        {applicationOpen ? 'Close form' : 'Apply Now'} <ArrowRight size={15} />
                      </button>
                    </div>
                    {selectedJob.postedOn && (
                      <div className="career-detail-date">
                        <CalendarDays size={14} /> Posted {formatPostedDate(selectedJob.postedOn)}
                      </div>
                    )}
                    <div className="career-detail-content">
                      <section>
                        <h3>Job Description</h3>
                        <p>
                          {selectedJob.description ??
                            'A detailed role description has not been provided for this opening.'}
                        </p>
                      </section>
                      {descriptionSections.overview && (
                        <section>
                          <h3>Job Overview</h3>
                          <p>{descriptionSections.overview}</p>
                        </section>
                      )}
                      {descriptionSections.responsibilities && (
                        <section>
                          <h3>Responsibilities</h3>
                          <p>{descriptionSections.responsibilities}</p>
                        </section>
                      )}
                      {descriptionSections.qualifications && (
                        <section>
                          <h3>Required Qualifications</h3>
                          <p>{descriptionSections.qualifications}</p>
                        </section>
                      )}
                      {descriptionSections.skills && (
                        <section>
                          <h3>Required Skills</h3>
                          <p>{descriptionSections.skills}</p>
                        </section>
                      )}
                    </div>
                    {applicationOpen && !applicationSuccess && (
                      <div ref={applicationFormRef}>
                        <CandidateApplicationForm
                          title={`Apply for ${selectedJob.title}`}
                          description="Share contact details, a resume, and any context you would like the hiring team to consider."
                          pending={applicationPending}
                          error={applicationError}
                          submitLabel="Submit Application"
                          onSubmit={submitApplication}
                          onCancel={() => setApplicationOpen(false)}
                        />
                      </div>
                    )}
                    {applicationSuccess && (
                      <div className="career-application-success" role="status">
                        <CheckCircle2 size={34} />
                        <h3>{applicationAlreadyExists ? 'Application already exists' : 'Application submitted'}</h3>
                        <p>
                          {applicationAlreadyExists
                            ? `An application for ${selectedJob.title} was already on file. No duplicate candidate record was created.`
                            : `Your application for ${selectedJob.title} has been saved.`}{' '}
                          Reference: {submittedApplicantId}. {applicationWorkflowMessage}
                        </p>
                        <button type="button" className="careers-detail-button" onClick={closeJobDetails}>Back to opportunities</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="careers-listing-heading">
                  <div>
                    <span className="careers-section-kicker">Find your next step</span>
                    <h2>Open opportunities</h2>
                    <p>Explore roles across our teams and find where you can make a difference.</p>
                  </div>
                  <div className="careers-results-count" aria-live="polite">
                    <BriefcaseBusiness size={16} />
                    <span>{resultsLabel}</span>
                  </div>
                </div>

                <div className="careers-filters" aria-label="Filter job listings">
                  <label className="careers-search-field">
                    <Search size={18} aria-hidden="true" />
                    <input
                      type="search"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search by job title or keyword"
                      aria-label="Search jobs by title or keyword"
                    />
                  </label>
                  <label className="careers-select-field">
                    <span className="visually-hidden">Department</span>
                    <select
                      value={department}
                      onChange={(event) => setDepartment(event.target.value)}
                      aria-label="Filter by department"
                    >
                      <option value="">All departments</option>
                      {departments.map((item) => <option key={item}>{item}</option>)}
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </label>
                  <label className="careers-select-field">
                    <span className="visually-hidden">Location</span>
                    <select
                      value={location}
                      onChange={(event) => setLocation(event.target.value)}
                      aria-label="Filter by location"
                    >
                      <option value="">All locations</option>
                      {locations.map((item) => <option key={item}>{item}</option>)}
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </label>
                  <label className="careers-select-field">
                    <span className="visually-hidden">Employment type</span>
                    <select
                      value={employmentType}
                      onChange={(event) => setEmploymentType(event.target.value)}
                      aria-label="Filter by employment type"
                    >
                      <option value="">All types</option>
                      {employmentTypes.map((item) => <option key={item}>{item}</option>)}
                    </select>
                    <ChevronDown size={15} aria-hidden="true" />
                  </label>
                  <button
                    type="button"
                    className="careers-reset-button"
                    onClick={resetFilters}
                    aria-label="Clear all filters"
                  >
                    <SlidersHorizontal size={16} /> Clear
                  </button>
                </div>

                {jobsLoading && (
                  <div className="careers-empty-state" role="status">
                    <div className="careers-empty-icon"><BriefcaseBusiness size={23} /></div>
                    <h3>Loading published opportunities</h3>
                    <p>Fetching current openings from the Careers service.</p>
                  </div>
                )}
                {jobsError && (
                  <div className="careers-empty-state" role="alert">
                    <div className="careers-empty-icon"><BriefcaseBusiness size={23} /></div>
                    <h3>Live job listings unavailable</h3>
                    <p>{jobsError}</p>
                    <button
                      type="button"
                      className="careers-detail-button"
                      onClick={retryJobs}
                    >
                      Try again
                    </button>
                  </div>
                )}
                {!jobsLoading && !jobsError && filteredJobs.length > 0 && (
                  <div className="careers-job-list">
                    {filteredJobs.map((job) => (
                      <article className="careers-job-card" key={job.id}>
                        <div className="careers-job-card-main">
                          <span className="careers-job-icon"><BriefcaseBusiness size={20} /></span>
                          <div className="careers-job-title-block">
                            <span className="careers-job-department">
                              {job.department ?? job.company}
                            </span>
                            <h3>{job.title}</h3>
                            <div className="career-job-meta">
                              <span><BriefcaseBusiness size={14} />{job.company}</span>
                              {job.designation && (
                                <span><Users size={14} />{job.designation}</span>
                              )}
                              {job.location && (
                                <span><MapPin size={14} />{job.location}</span>
                              )}
                              {job.experience && (
                                <span><Clock3 size={14} />{job.experience}</span>
                              )}
                              {job.employmentType && (
                                <span><Clock3 size={14} />{job.employmentType}</span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="careers-job-card-footer">
                          <span className="careers-published-date">
                            <CalendarDays size={14} />
                            {formatPostedDate(job.postedOn)
                              ? `Posted ${formatPostedDate(job.postedOn)}`
                              : 'Posted date unavailable'}
                          </span>
                          <div className="careers-job-actions">
                            <button
                              type="button"
                              className="careers-detail-button"
                              onClick={() => openJobDetails(job.id)}
                            >
                              View Details
                            </button>
                            <button
                              type="button"
                              className="careers-apply-button"
                              onClick={() => openApplication(job.id)}
                            >
                              Apply Now <ArrowRight size={15} />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                {!jobsLoading && !jobsError && jobs.length === 0 && (
                  <div className="careers-empty-state">
                    <div className="careers-empty-icon"><BriefcaseBusiness size={23} /></div>
                    <h3>No published, open roles found</h3>
                    <p>
                      Only roles HR has published and left open are shown here.
                      Check back later for new opportunities.
                    </p>
                  </div>
                )}
                {!jobsLoading &&
                  !jobsError &&
                  jobs.length > 0 &&
                  filteredJobs.length === 0 && (
                    <div className="careers-empty-state">
                      <div className="careers-empty-icon"><Search size={23} /></div>
                      <h3>No matching opportunities</h3>
                      <p>Try changing your search or clearing the selected filters.</p>
                      <button
                        type="button"
                        className="careers-detail-button"
                        onClick={resetFilters}
                      >
                        Clear filters
                      </button>
                    </div>
                  )}
              </>
            )}
          </div>
        </section>

        <section className="careers-bottom-cta">
          <div className="careers-container careers-bottom-inner">
            <div>
              <span className="careers-section-kicker">Stay connected</span>
              <h2>Good work starts with good people.</h2>
              <p>Learn more about the people-first platform we’re building.</p>
            </div>
            <Link className="careers-home-button" to="/">
              Discover AI-HRMS <ArrowRight size={16} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="careers-footer">
        <div className="careers-container careers-footer-inner">
          <Link className="careers-brand careers-footer-brand" to="/">
            <span className="careers-brand-mark" aria-hidden="true">
              <BriefcaseBusiness size={17} />
            </span>
            <span>AI-HRMS</span>
          </Link>
          <span>AI-assisted. People-led.</span>
          <Link to="/#contact">Contact us <ArrowRight size={14} /></Link>
        </div>
      </footer>
    </div>
  )
}

function isPresent(value: string | undefined): value is string {
  return value !== undefined
}

export default CareersPage
