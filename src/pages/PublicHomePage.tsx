import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Award,
  BadgeCheck,
  BarChart3,
  Bot,
  BriefcaseBusiness,
  Check,
  ChevronRight,
  CircleUserRound,
  ClipboardCheck,
  FileText,
  HeartHandshake,
  Menu,
  MessageCircle,
  Network,
  Search,
  ShieldCheck,
  Sparkles,
  Target,
  Users,
  UserRoundCheck,
  X,
  type LucideIcon,
} from 'lucide-react'
import ThemeToggleButton from '../components/ThemeToggleButton'
import './PublicHomePage.css'

type IconItem = {
  icon: LucideIcon
  title: string
  description: string
}

const features: IconItem[] = [
  {
    icon: FileText,
    title: 'AI Resume Screening',
    description:
      'Surface relevant experience and skills across applications with AI-assisted resume review.',
  },
  {
    icon: Target,
    title: 'Candidate Ranking',
    description:
      'Bring role-aligned candidate profiles into focus to support a more consistent review process.',
  },
  {
    icon: MessageCircle,
    title: 'AI Interview Assistance',
    description:
      'Help interview teams prepare thoughtful questions and capture structured feedback.',
  },
  {
    icon: ShieldCheck,
    title: 'HR Policy Assistant',
    description:
      'Make policy information easier to find and understand across the employee journey.',
  },
  {
    icon: HeartHandshake,
    title: 'Employee Experience Assistant',
    description:
      'Offer employees a helpful starting point for common workplace questions and guidance.',
  },
  {
    icon: Sparkles,
    title: 'AI Document Generation',
    description:
      'Support HR teams with first drafts of routine people documents and communications.',
  },
  {
    icon: UserRoundCheck,
    title: 'Employee Onboarding',
    description:
      'Bring onboarding activities, information, and next steps into a clearer shared experience.',
  },
  {
    icon: Award,
    title: 'Performance Management',
    description:
      'Support meaningful check-ins, goal setting, and performance conversations throughout the year.',
  },
]

const workflow = [
  'Job Posting',
  'Job Applicant',
  'Matching Candidate',
  'Shortlist',
  'Interview',
  'Job Offer',
  'Background Verification',
  'Job Appointment',
]

const solutions: IconItem[] = [
  {
    icon: BriefcaseBusiness,
    title: 'For HR teams',
    description:
      'Connect essential people operations and make everyday HR workflows easier to navigate.',
  },
  {
    icon: Search,
    title: 'For recruiters',
    description:
      'Keep roles, candidate reviews, and interview coordination in one organized hiring journey.',
  },
  {
    icon: CircleUserRound,
    title: 'For employees',
    description:
      'Give people a more approachable way to find resources and stay connected to their workplace.',
  },
  {
    icon: Network,
    title: 'For managers',
    description:
      'Support teams with clearer onboarding, ongoing conversations, and people processes.',
  },
]

const benefits: IconItem[] = [
  {
    icon: Bot,
    title: 'Less repetitive work',
    description:
      'Use AI assistance to support routine tasks while keeping people at the center of decisions.',
  },
  {
    icon: ClipboardCheck,
    title: 'More organized recruitment',
    description:
      'Keep hiring activities and candidate progress connected in a consistent workflow.',
  },
  {
    icon: BarChart3,
    title: 'Clearer candidate reviews',
    description:
      'Bring relevant candidate information together to support thoughtful, informed review.',
  },
  {
    icon: HeartHandshake,
    title: 'A better employee experience',
    description:
      'Make workplace guidance and people processes feel more accessible and connected.',
  },
]

function PublicHomePage() {
  const [menuOpen, setMenuOpen] = useState(false)

  const closeMenu = () => setMenuOpen(false)

  return (
    <div className="public-site">
      <header className="public-header">
        <div className="public-header-inner">
          <a className="public-brand" href="#home" onClick={closeMenu}>
            <span className="public-brand-mark" aria-hidden="true">
              <BriefcaseBusiness size={19} strokeWidth={2.2} />
            </span>
            <span>AI-HRMS</span>
          </a>

          <div className="public-mobile-controls">
            <ThemeToggleButton className="public-theme-toggle" />
            <button
              type="button"
              className="public-menu-toggle"
              aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={21} /> : <Menu size={21} />}
            </button>
          </div>

          <nav
            className={`public-nav${menuOpen ? ' is-open' : ''}`}
            aria-label="Main navigation"
          >
            <a href="#home" onClick={closeMenu}>Home</a>
            <a href="#features" onClick={closeMenu}>Features</a>
            <a href="#solutions" onClick={closeMenu}>Solutions</a>
            <Link to="/careers" onClick={closeMenu}>Careers</Link>
            <a href="#about" onClick={closeMenu}>About</a>
            <a href="#contact" onClick={closeMenu}>Contact</a>
            <div className="public-mobile-actions">
              <Link className="public-button public-button-outline" to="/login" onClick={closeMenu}>
                Login
              </Link>
              <Link className="public-button public-button-primary" to="/login" onClick={closeMenu}>
                Get started <ArrowRight size={16} />
              </Link>
            </div>
          </nav>

          <div className="public-header-actions">
            <ThemeToggleButton className="public-theme-toggle" />
            <Link className="public-login-link" to="/login">Login</Link>
            <Link className="public-button public-button-primary public-button-small" to="/login">
              Get started <ArrowRight size={15} />
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="public-hero" id="home">
          <div className="public-container public-hero-grid">
            <div className="public-hero-copy">
              <div className="public-eyebrow">
                <span className="public-eyebrow-spark"><Sparkles size={14} /></span>
                People-first. AI-powered.
              </div>
              <h1>
                A smarter way to
                <span> hire, support,</span>
                <br className="desktop-break" /> and grow your people.
              </h1>
              <p className="public-hero-description">
                Meet AI-HRMS: one connected platform for thoughtful recruitment,
                better employee experiences, and confident talent management.
              </p>
              <div className="public-hero-actions">
                <Link className="public-button public-button-primary public-button-large" to="/login">
                  Get started <ArrowRight size={17} />
                </Link>
                <a className="public-button public-button-light public-button-large" href="#features">
                  Explore features <ArrowDown size={16} />
                </a>
              </div>
              <div className="public-hero-note">
                <span className="public-note-check"><Check size={13} /></span>
                Designed to bring people workflows together
              </div>
            </div>

            <div className="public-hero-visual" aria-label="Illustrative AI-HRMS platform preview">
              <div className="public-orbit public-orbit-one" />
              <div className="public-orbit public-orbit-two" />
              <div className="public-float-card public-float-top">
                <span className="public-float-icon"><Sparkles size={15} /></span>
                <span><strong>AI-assisted</strong><small>People workflows</small></span>
              </div>
              <div className="public-dashboard">
                <div className="public-dashboard-topbar">
                  <div className="public-dashboard-dots"><i /><i /><i /></div>
                  <span className="public-dashboard-toplabel">AI-HRMS <span>Preview</span></span>
                  <span className="public-dashboard-avatar">HR</span>
                </div>
                <div className="public-dashboard-body">
                  <div className="public-dashboard-side">
                    <span className="side-logo"><BriefcaseBusiness size={14} /></span>
                    <span className="side-line active"><BarChart3 size={13} /></span>
                    <span className="side-line"><Users size={13} /></span>
                    <span className="side-line"><FileText size={13} /></span>
                    <span className="side-line"><MessageCircle size={13} /></span>
                  </div>
                  <div className="public-dashboard-content">
                    <div className="public-dash-greeting">
                      <div>
                        <span className="public-dash-overline">PEOPLE OVERVIEW</span>
                        <h3>A connected view of your team</h3>
                      </div>
                      <span className="public-dash-date">Workspace preview</span>
                    </div>
                    <div className="public-dash-cards">
                      <div className="public-dash-card">
                        <span className="public-dash-card-icon lavender"><BriefcaseBusiness size={15} /></span>
                        <span className="public-dash-card-label">Recruitment</span>
                        <span className="public-dash-card-value">Hiring workspace</span>
                        <span className="public-dash-card-caption">Roles &amp; candidates</span>
                      </div>
                      <div className="public-dash-card">
                        <span className="public-dash-card-icon blue"><Users size={15} /></span>
                        <span className="public-dash-card-label">People</span>
                        <span className="public-dash-card-value">Employee experience</span>
                        <span className="public-dash-card-caption">Connected workflows</span>
                      </div>
                    </div>
                    <div className="public-dash-lower">
                      <div className="public-dash-chart">
                        <div className="public-dash-chart-head">
                          <span>Hiring workflow</span>
                          <span className="chart-period">Overview</span>
                        </div>
                        <div className="public-chart">
                          <div className="chart-y-labels"><span>Review</span><span>Interview</span><span>Offer</span><span>Join</span></div>
                          <div className="chart-bars" aria-hidden="true">
                            <i style={{ height: '48%' }} /><i style={{ height: '66%' }} />
                            <i style={{ height: '55%' }} /><i style={{ height: '78%' }} />
                            <i style={{ height: '64%' }} /><i style={{ height: '88%' }} />
                            <i style={{ height: '70%' }} /><i style={{ height: '96%' }} />
                            <i style={{ height: '76%' }} /><i style={{ height: '85%' }} />
                          </div>
                        </div>
                      </div>
                      <div className="public-dash-assist">
                        <span className="public-assist-icon"><Sparkles size={16} /></span>
                        <span className="public-assist-label">AI HR ASSISTANT</span>
                        <strong>People support, made simpler.</strong>
                        <span className="public-assist-link">Explore assistance <ChevronRight size={13} /></span>
                      </div>
                    </div>
                  </div>
                </div>
                <div className="public-dashboard-caption">
                  <span className="caption-dot" /> Illustrative platform preview
                </div>
              </div>
              <div className="public-float-card public-float-bottom">
                <span className="public-float-icon blue"><BadgeCheck size={16} /></span>
                <span><strong>People first</strong><small>Every step of the journey</small></span>
                <ArrowUpRight className="float-arrow" size={16} />
              </div>
            </div>
          </div>
          <div className="public-hero-bottom-glow" />
        </section>

        <section className="public-trust-strip" aria-label="Platform focus areas">
          <div className="public-container public-trust-inner">
            <span>One platform for every stage of the people journey</span>
            <div><BriefcaseBusiness size={16} /> Recruitment</div>
            <div><Users size={16} /> Employee experience</div>
            <div><Award size={16} /> Talent management</div>
          </div>
        </section>

        <section className="public-section public-features" id="features">
          <div className="public-container">
            <div className="public-section-heading">
              <span className="public-section-kicker">A connected people platform</span>
              <h2>Everything HR needs, <span>working together.</span></h2>
              <p>
                Purposeful tools for the moments that matter—from the first
                application to every chapter of an employee’s journey.
              </p>
            </div>
            <div className="public-feature-grid">
              {features.map(({ icon: Icon, title, description }, index) => (
                <article className="public-feature-card" key={title}>
                  <div className={`public-feature-icon feature-tone-${index % 4}`}>
                    <Icon size={20} strokeWidth={1.8} />
                  </div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                  <span className="public-card-arrow" aria-hidden="true"><ArrowUpRight size={16} /></span>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="public-section public-workflow-section" id="workflow">
          <div className="public-container">
            <div className="public-workflow-heading">
              <div className="public-section-heading public-section-heading-left">
                <span className="public-section-kicker">How it works</span>
                <h2>From open role to <span>day one.</span></h2>
                <p>
                  Follow a clear recruitment journey, with connected steps for
                  candidates and the teams bringing them on board.
                </p>
              </div>
              <div className="public-workflow-mark"><Network size={24} /><span>One connected<br />hiring journey</span></div>
            </div>
            <div className="public-workflow">
              {workflow.map((step, index) => (
                <div className="public-workflow-item" key={step}>
                  <div className={`public-workflow-node${index === workflow.length - 1 ? ' final' : ''}`}>
                    <span>{String(index + 1).padStart(2, '0')}</span>
                    <span className="workflow-node-icon">
                      {index === 0 && <BriefcaseBusiness size={18} />}
                      {index === 1 && <CircleUserRound size={18} />}
                      {index === 2 && <Target size={18} />}
                      {index === 3 && <ClipboardCheck size={18} />}
                      {index === 4 && <MessageCircle size={18} />}
                      {index === 5 && <FileText size={18} />}
                      {index === 6 && <ShieldCheck size={18} />}
                      {index === 7 && <BadgeCheck size={18} />}
                    </span>
                  </div>
                  <p>{step}</p>
                  {index < workflow.length - 1 && <span className="public-workflow-arrow"><ArrowRight size={15} /></span>}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="public-section public-solutions-section" id="solutions">
          <div className="public-container public-solutions-grid">
            <div className="public-section-heading public-section-heading-left">
              <span className="public-section-kicker">Built around people</span>
              <h2>One platform.<br /><span>Every perspective.</span></h2>
              <p>
                AI-HRMS brings the people behind every process into a shared,
                thoughtful experience—without losing sight of what each role needs.
              </p>
              <a className="public-text-link" href="#about">Discover our approach <ArrowRight size={16} /></a>
            </div>
            <div className="public-solutions-list">
              {solutions.map(({ icon: Icon, title, description }, index) => (
                <article className="public-solution-card" key={title}>
                  <span className={`public-solution-icon solution-tone-${index}`}><Icon size={19} /></span>
                  <div><h3>{title}</h3><p>{description}</p></div>
                  <ChevronRight className="solution-chevron" size={18} />
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="public-section public-benefits-section">
          <div className="public-container">
            <div className="public-section-heading">
              <span className="public-section-kicker">A more human way to work</span>
              <h2>Make room for <span>meaningful work.</span></h2>
              <p>
                Bring structure to everyday processes so HR teams can focus more
                of their energy on people.
              </p>
            </div>
            <div className="public-benefits-grid">
              {benefits.map(({ icon: Icon, title, description }) => (
                <article className="public-benefit-card" key={title}>
                  <div className="public-benefit-icon"><Icon size={19} /></div>
                  <h3>{title}</h3>
                  <p>{description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="public-about-section" id="about">
          <div className="public-container public-about-grid">
            <div className="public-about-art" aria-hidden="true">
              <div className="about-art-ring ring-one" />
              <div className="about-art-ring ring-two" />
              <div className="about-art-center"><HeartHandshake size={42} strokeWidth={1.5} /></div>
              <span className="about-art-chip chip-one"><Users size={16} /> People</span>
              <span className="about-art-chip chip-two"><Sparkles size={16} /> AI</span>
              <span className="about-art-chip chip-three"><BriefcaseBusiness size={16} /> Work</span>
            </div>
            <div className="public-section-heading public-section-heading-left">
              <span className="public-section-kicker">About AI-HRMS</span>
              <h2>Technology that makes work <span>more human.</span></h2>
              <p>
                AI-HRMS is being built to help organizations bring recruitment,
                employee experience, and talent management into one considered
                platform. We believe AI can make people processes more helpful
                and organized—while people remain at the heart of every decision.
              </p>
              <div className="public-about-points">
                <span><Check size={15} /> People-centered by design</span>
                <span><Check size={15} /> Thoughtful AI assistance</span>
                <span><Check size={15} /> Connected HR workflows</span>
              </div>
            </div>
          </div>
        </section>

        <section className="public-final-cta" id="contact">
          <div className="public-cta-orb cta-orb-left" />
          <div className="public-cta-orb cta-orb-right" />
          <div className="public-container public-cta-content">
            <span className="public-cta-kicker"><Sparkles size={14} /> Your people journey, connected</span>
            <h2>Ready to make HR work <span>better for everyone?</span></h2>
            <p>Explore the AI-HRMS workspace and see what a more connected people platform can look like.</p>
            <div className="public-cta-actions">
              <Link className="public-button public-button-white public-button-large" to="/login">
                Explore the platform <ArrowRight size={17} />
              </Link>
              <Link className="public-cta-login" to="/login">Already have access? Sign in <ChevronRight size={15} /></Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="public-footer">
        <div className="public-container">
          <div className="public-footer-main">
            <div className="public-footer-brand-block">
              <a className="public-brand" href="#home">
                <span className="public-brand-mark" aria-hidden="true"><BriefcaseBusiness size={19} /></span>
                <span>AI-HRMS</span>
              </a>
              <p>AI-powered recruitment, employee experience, and talent management—thoughtfully connected.</p>
            </div>
            <div className="public-footer-column">
              <h3>Explore</h3>
              <a href="#features">Features</a>
              <a href="#workflow">How it works</a>
              <a href="#solutions">Solutions</a>
              <a href="#about">About</a>
            </div>
            <div className="public-footer-column">
              <h3>Platform</h3>
              <a href="#features">Recruitment</a>
              <a href="#features">Employee experience</a>
              <a href="#features">Talent management</a>
              <Link to="/login">Sign in</Link>
            </div>
            <div className="public-footer-column">
              <h3>Get in touch</h3>
              <p>For product and partnership inquiries</p>
              <a href="mailto:hello@ai-hrms.example">hello@ai-hrms.example</a>
            </div>
          </div>
          <div className="public-footer-bottom">
            <span>© AI-HRMS. Built for better work.</span>
            <span className="public-footer-note">AI-assisted. People-led.</span>
          </div>
        </div>
      </footer>
    </div>
  )
}

export default PublicHomePage
