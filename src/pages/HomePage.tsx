import { House } from 'lucide-react'
import PagePlaceholder from '../components/PagePlaceholder'

function HomePage() {
  return (
    <PagePlaceholder
      category="Workspace"
      title="Welcome to AI-HRMS"
      summary="Your people and talent management workspace is ready for its next development phase."
      icon={House}
    />
  )
}

export default HomePage
