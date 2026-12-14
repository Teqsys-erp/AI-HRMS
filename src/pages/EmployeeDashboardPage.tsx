import { Users } from 'lucide-react'
import PagePlaceholder from '../components/PagePlaceholder'

function EmployeeDashboardPage() {
  return (
    <PagePlaceholder
      category="People"
      title="Employee Dashboard"
      summary="A dedicated starting point for employee experience and talent management."
      icon={Users}
    />
  )
}

export default EmployeeDashboardPage
