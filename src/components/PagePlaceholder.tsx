import type { LucideIcon } from 'lucide-react'
import BackButton from './BackButton'

type PagePlaceholderProps = {
  category: string
  title: string
  summary: string
  icon: LucideIcon
}

function PagePlaceholder({
  category,
  title,
  summary,
  icon: Icon,
}: PagePlaceholderProps) {
  return (
    <section
      aria-labelledby="page-title"
      className="mx-auto max-w-4xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10"
    >
      <div className="flex items-start gap-3">
        <BackButton fallbackTo="/hr-dashboard" />
        <div className="min-w-0">
          <p className="text-sm font-medium text-indigo-700">{category}</p>
          <div className="mt-6 flex size-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
            <Icon aria-hidden="true" size={22} />
          </div>
          <h2
            id="page-title"
            className="mt-5 text-2xl font-semibold tracking-tight text-slate-900"
          >
            {title}
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">{summary}</p>
        </div>
      </div>
      <div className="mt-8 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-5">
        <p className="text-sm font-medium text-slate-800">Page structure ready</p>
        <p className="mt-1 text-sm text-slate-500">
          Detailed workflows and data views will be added in a later step. No
          backend data is connected.
        </p>
      </div>
    </section>
  )
}

export default PagePlaceholder
