// src/pages/Write.jsx — Write section overview (/write).
// Three entry points to existing pages. The only data shown is today's DayFrame
// progress, counted in the browser from the existing /api/dayframe/entries list.
// No AI call is made from this page.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { NotebookPen, BookOpen, Video, ArrowRight } from 'lucide-react'
import { Card } from '../dayframe/components/ui.jsx'
import { SECTIONS } from '../dayframe/template.js'
import { getDayFrameEntries, memoryApi } from '../lib/api.js'
import EntryTimeline from '../write/EntryTimeline.jsx'

// Local calendar date as YYYY-MM-DD (DayFrame stores journalDate per calendar day).
function localIsoDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

function hasText(v) {
  if (v == null) return false
  if (typeof v === 'string') return v.trim().length > 0
  if (Array.isArray(v)) return v.some(hasText)
  if (typeof v === 'object') return Object.values(v).some(hasText)
  return true
}

// How many of the template's prompts have something written in them.
export function countFilledSections(content) {
  if (!content) return 0
  return SECTIONS.filter((s) => hasText(content[s.key])).length
}

const linkStyles = {
  primary: { background: 'var(--color-primary)', color: '#fff' },
  soft: { background: 'color-mix(in srgb, var(--color-primary) 10%, transparent)', color: 'var(--color-primary)' },
}

function CardLink({ to, variant = 'soft', children }) {
  return (
    <Link
      to={to}
      className="mt-auto inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-2xl text-sm font-medium transition-opacity hover:opacity-90"
      style={linkStyles[variant]}
    >
      {children} <ArrowRight size={14} aria-hidden="true" />
    </Link>
  )
}

function SectionCard({ icon: Icon, label, title, body, children }) {
  return (
    <Card className="p-6 flex flex-col gap-3 min-h-[230px]">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--color-text-muted)' }}>
        <Icon size={15} aria-hidden="true" /> {label}
      </div>
      <h2 className="text-xl font-semibold" style={{ color: 'var(--color-text)' }}>{title}</h2>
      <p className="text-sm leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>{body}</p>
      {children}
    </Card>
  )
}

export default function Write() {
  const { t } = useTranslation()
  // status: loading | none | started | error
  const [today, setToday] = useState({ status: 'loading', filled: 0 })

  useEffect(() => {
    let cancelled = false
    const iso = localIsoDate()
    getDayFrameEntries({ from: iso, to: iso, limit: 1 })
      .then((res) => {
        if (cancelled) return
        const entry = res?.entries?.[0]
        setToday(entry
          ? { status: 'started', filled: countFilledSections(entry.structuredContent) }
          : { status: 'none', filled: 0 })
      })
      .catch(() => { if (!cancelled) setToday({ status: 'error', filled: 0 }) })
    return () => { cancelled = true }
  }, [])

  // Past entries preview: latest 4, from the Memory index without any AI call.
  const [recent, setRecent] = useState({ status: 'loading', items: [] })
  useEffect(() => {
    let cancelled = false
    memoryApi.items({ noAi: 1, limit: 4 })
      .then((res) => { if (!cancelled) setRecent({ status: 'ready', items: res.items || [] }) })
      .catch(() => { if (!cancelled) setRecent({ status: 'error', items: [] }) })
    return () => { cancelled = true }
  }, [])

  const total = SECTIONS.length

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-10 pb-16">
      <header className="mb-8">
        <h1 className="text-3xl font-semibold" style={{ color: 'var(--color-text)' }}>{t('write.title')}</h1>
        <p className="mt-2 text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('write.subtitle')}</p>
      </header>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <SectionCard icon={NotebookPen} label={t('write.dailyLabel')} title={t('write.dailyTitle')} body={t('write.dailyBody')}>
          <div className="flex flex-wrap items-center gap-2 text-sm" role="status" aria-live="polite" style={{ color: 'var(--color-text)' }}>
            {today.status === 'loading' && <span style={{ color: 'var(--color-text-muted)' }}>{t('write.dailyLoading')}</span>}
            {today.status === 'none' && <span>{t('write.dailyNotStarted')}</span>}
            {today.status === 'error' && <span style={{ color: 'var(--color-text-muted)' }}>{t('write.dailyUnavailable')}</span>}
            {today.status === 'started' && (
              <>
                <span className="font-semibold">{t('write.dailyProgress', { filled: today.filled, total })}</span>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)', color: 'var(--color-primary)' }}>
                  {t('write.counted')}
                </span>
              </>
            )}
          </div>
          <CardLink to="/write/daily" variant="primary">
            {today.status === 'started' ? t('write.dailyContinue') : t('write.dailyOpen')}
          </CardLink>
        </SectionCard>

        <SectionCard icon={BookOpen} label={t('write.journalLabel')} title={t('write.journalTitle')} body={t('write.journalBody')}>
          <CardLink to="/write/journal">{t('write.journalOpen')}</CardLink>
        </SectionCard>

        <SectionCard icon={Video} label={t('write.recordLabel')} title={t('write.recordTitle')} body={t('write.recordBody')}>
          <CardLink to="/write/record">{t('write.recordOpen')}</CardLink>
        </SectionCard>
      </div>

      <section className="mt-12 max-w-2xl" aria-labelledby="write-recent">
        <div className="flex items-center justify-between mb-5">
          <h2 id="write-recent" className="text-xl font-semibold" style={{ color: 'var(--color-text)' }}>{t('pastEntries.title')}</h2>
          <Link to="/write/entries" className="inline-flex items-center gap-1 text-sm min-h-[44px]" style={{ color: 'var(--color-primary)' }}>
            {t('pastEntries.seeAll')} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
        {recent.status === 'loading' && <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.loading')}</p>}
        {recent.status === 'error' && <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.error')}</p>}
        {recent.status === 'ready' && recent.items.length === 0 && <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.empty')}</p>}
        {recent.items.length > 0 && <EntryTimeline items={recent.items} />}
      </section>
    </div>
  )
}
