import { CalendarDays } from 'lucide-react'
import PagePlaceholder from '../components/PagePlaceholder'

function InterviewManagementPage() {
  return (
    <PagePlaceholder
      category="Recruitment"
      title="Interview Management"
      summary="A workspace for coordinating interview plans and feedback."
      icon={CalendarDays}
    />
  )
}

export default InterviewManagementPage
