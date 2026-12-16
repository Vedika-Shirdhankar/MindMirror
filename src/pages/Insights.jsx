// src/pages/Insights.jsx — one page, three views (/insights?view=week|month|year).
// Reuses Reflection Studio in "Insights mode": counted facts and what the user recorded
// load without any AI call; the AI reflection is written only when the user clicks.
// Analytics, Patterns and Growth are unchanged and still linked from here.
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Scroll, Sparkles, ArrowRight } from 'lucide-react'
import ReflectionStudio from '../memory/ReflectionStudio.jsx'
import { WeeklyMoodSection } from '../home/DashboardParts.jsx'
import SmartMoodCalendar from '../components/calendar/SmartMoodCalendar.jsx'

const VIEWS = ['week', 'month', 'year']

function Tag({ tone, children }) {
  const tones = {
    counted: { background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)', color: 'var(--color-text)' },
    you: { background: 'rgba(93,202,165,0.14)', color: 'var(--color-text)' },
    ai: { background: 'rgba(239,159,39,0.16)', color: 'var(--color-text)' },
  }
  return <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full" style={tones[tone]}>{children}</span>
}

function MoreLink({ to, icon: Icon, title, body }) {
  return (
    <Link to={to} className="flex items-start gap-3 p-4 rounded-2xl min-h-[44px] transition-colors hover:bg-black/[0.03]"
      style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)' }}>
      <Icon size={18} aria-hidden="true" style={{ color: 'var(--color-primary)', marginTop: 2 }} />
      <span className="flex-1">
        <span className="block text-sm font-semibold" style={{ color: 'var(--color-text)' }}>{title}</span>
        <span className="block text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{body}</span>
      </span>
      <ArrowRight size={14} aria-hidden="true" style={{ color: 'var(--color-text-muted)', marginTop: 4 }} />
    </Link>
  )
}

export default function Insights() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const view = VIEWS.includes(params.get('view')) ? params.get('view') : 'week'
  const setView = (v) => setParams(v === 'week' ? {} : { view: v }, { replace: true })

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-10 py-8">
      <header className="flex flex-wrap items-end justify-between gap-4 mb-4">
        <div>
          <h1 className="text-3xl font-semibold" style={{ color: 'var(--color-text)' }}>{t('insights.title')}</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('insights.subtitle')}</p>
        </div>
        <div role="tablist" aria-label={t('insights.viewLabel')} className="inline-flex gap-1 p-1 rounded-2xl"
          style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)' }}>
          {VIEWS.map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
              className="min-h-[40px] px-4 rounded-xl text-sm transition-colors"
              style={view === v ? { background: 'var(--color-primary)', color: '#fff', fontWeight: 600 } : { color: 'var(--color-text-muted)' }}>
              {t(`insights.${v}`)}
            </button>
          ))}
        </div>
      </header>

      <p className="flex flex-wrap items-center gap-2 text-xs mb-6" style={{ color: 'var(--color-text-muted)' }}>
        <Tag tone="counted">{t('insights.tagCounted')}</Tag>{t('insights.tagCountedHint')}
        <Tag tone="you">{t('insights.tagYou')}</Tag>{t('insights.tagYouHint')}
        <Tag tone="ai">{t('insights.tagAi')}</Tag>{t('insights.tagAiHint')}
      </p>

      <div role="tabpanel" aria-label={t(`insights.${view}`)}>
        {/* Moved from the old Dashboard: weekly mood chart (Week) and Smart Mood Calendar (Month). */}
        {view === 'week' && <WeeklyMoodSection />}
        {view === 'month' && <div className="mb-6"><SmartMoodCalendar /></div>}
        <ReflectionStudio key={view} period={view} insightsMode />
      </div>

      <section className="mt-10" aria-labelledby="insights-more">
        <h2 id="insights-more" className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--color-text-muted)' }}>{t('insights.more')}</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {view === 'month' && <MoreLink to="/letter-from-mirror" icon={Scroll} title={t('insights.letterTitle')} body={t('insights.letterBody')} />}
          {view === 'year' && <MoreLink to="/life-report" icon={Sparkles} title={t('insights.reportTitle')} body={t('insights.reportBody')} />}
          <MoreLink to="/analytics" icon={ArrowRight} title={t('nav.analytics')} body={t('insights.olderBody')} />
          <MoreLink to="/patterns" icon={ArrowRight} title={t('nav.patterns')} body={t('insights.olderBody')} />
          <MoreLink to="/growth" icon={ArrowRight} title={t('nav.growth')} body={t('insights.olderBody')} />
        </div>
      </section>
    </div>
  )
}
