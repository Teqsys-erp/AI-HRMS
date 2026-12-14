import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './layouts/AppLayout'
import AIHRAssistantPage from './pages/AIHRAssistantPage'
import ApplicationsPage from './pages/ApplicationsPage'
import AIRecruitmentPage from './pages/AIRecruitmentPage'
import CandidatesPage from './pages/CandidatesPage'
import CandidateInterviewPage from './pages/CandidateInterviewPage'
import CandidateAptitudePage from './pages/CandidateAptitudePage'
import CareersPage from './pages/CareersPage'
import EmployeeDashboardPage from './pages/EmployeeDashboardPage'
import HomePage from './pages/HomePage'
import HRDashboardPage from './pages/HRDashboardPage'
import JobOpeningsPage from './pages/JobOpeningsPage'
import LoginPage from './pages/LoginPage'
import PublicHomePage from './pages/PublicHomePage'
import BackgroundVerificationPage from './pages/BackgroundVerificationPage'
import ApplicantsOfferPage from './pages/ApplicantsOfferPage'
import RequireAuth from './auth/RequireAuth'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import RegistrationPage from './pages/RegistrationPage'
import JobDetailsPage from './pages/JobDetailsPage'
import CandidateProfilePage from './pages/CandidateProfilePage'
import HelpCenterPage from './pages/HelpCenterPage'
import ThemeToggleButton from './components/ThemeToggleButton'

function App() {
  return (
    <Routes>
      <Route path="/" element={<PublicHomePage />} />
      <Route path="/careers" element={<CareersPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/register" element={<RegistrationPage />} />
      <Route
        path="/candidate/interview"
        element={<div className="app-content relative min-h-screen"><ThemeToggleButton className="public-auth-theme-toggle" /><CandidateInterviewPage /></div>}
      />
      <Route
        path="/candidate/aptitude"
        element={<div className="app-content relative min-h-screen"><ThemeToggleButton className="public-auth-theme-toggle" /><CandidateAptitudePage /></div>}
      />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
        <Route path="workspace" element={<HomePage />} />
        <Route path="hr-dashboard" element={<HRDashboardPage />} />
        <Route path="recruitment" element={<JobOpeningsPage />} />
        <Route path="recruitment/jobs/:jobId" element={<JobDetailsPage />} />
        <Route path="recruitment/jobs/:jobId/applicants/:applicationId" element={<CandidateProfilePage />} />
        <Route path="jobs" element={<JobOpeningsPage />} />
        <Route path="jobs/:jobId" element={<JobDetailsPage />} />
        <Route path="applications" element={<ApplicationsPage />} />
        <Route path="candidates" element={<CandidatesPage />} />
        <Route path="shortlisted" element={<CandidatesPage />} />
        <Route path="background-verification" element={<BackgroundVerificationPage />} />
        <Route path="applicants-offer" element={<ApplicantsOfferPage />} />
        <Route path="interviews" element={<AIRecruitmentPage />} />
        <Route path="ai-recruitment" element={<AIRecruitmentPage />} />
        <Route path="employees" element={<EmployeeDashboardPage />} />
        <Route path="assistant" element={<AIHRAssistantPage />} />
        <Route path="help" element={<HelpCenterPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  )
}

export default App
