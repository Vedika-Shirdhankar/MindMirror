// src/pages/PastEntries.jsx — every entry from every source (/write/entries).
// Built on the existing Memory index (/api/memory/items) with noAi=1, so opening
// this page never calls Gemini. Filters live in the URL: ?from=&to=&source=&rating=&mood=
import { useEffect, useState, useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import EntryTimeline, { SOURCE_STYLE, STUDIO_MOODS } from '../write/EntryTimeline.jsx'

const PAGE_SIZE = 20
const SOURCES = ['dayframe', 'journal', 'video', 'studio']
const ISO = /^\d{4}-\d{2}-\d{2}$/

export default function PastEntries() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const from = ISO.test(params.get('from') || '') ? params.get('from') : ''
  const to = ISO.test(params.get('to') || '') ? params.get('to') : ''
  const source = SOURCES.includes(params.get('source')) ? params.get('source') : ''
  // Mood as the user recorded it: a DayFrame day rating (1-5) OR a Journal Studio mood word.
  const rating = /^[1-5]$/.test(params.get('rating') || '') ? params.get('rating') : ''
  const mood = !rating && STUDIO_MOODS.includes(params.get('mood')) ? params.get('mood') : ''

  const [items, setItems] = useState([])
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [hasMore, setHasMore] = useState(false)
  const [status, setStatus] = useState('loading') // loading | ready | error | more

  const load = useCallback((pageNo) => {
    setStatus(pageNo === 1 ? 'loading' : 'more')
    return memoryApi.items({ noAi: 1, page: pageNo, limit: PAGE_SIZE, from, to, sourceType: source, rating, mood })
      .then((res) => {
        setItems((prev) => (pageNo === 1 ? (res.items ?? []) : [...prev, ...(res.items ?? [])]))
        setTotal(res.total)
        setHasMore(res.hasMore)
        setPage(pageNo)
        setStatus('ready')
      })
      .catch(() => setStatus('error'))
  }, [from, to, source, rating, mood])

  useEffect(() => { load(1) }, [load])

  const setFilter = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    setParams(next, { replace: true })
  }
  const filtered = Boolean(from || to || source || rating || mood)

  // One dropdown, two scales kept apart: value 'rating:4' or 'mood:hopeful'.
  const moodValue = rating ? `rating:${rating}` : mood ? `mood:${mood}` : ''
  const setMoodFilter = (v) => {
    const next = new URLSearchParams(params)
    next.delete('rating'); next.delete('mood')
    const [kind, val] = v.split(':')
    if (kind && val) next.set(kind, val)
    setParams(next, { replace: true })
  }

  const chip = (value, label) => {
    const active = source === value
    return (
      <button key={value || 'all'} type="button" role="radio" aria-checked={active}
        onClick={() => setFilter('source', value)}
        className="min-h-[44px] px-4 rounded-2xl text-sm font-medium transition-colors"
        style={active
          ? { background: 'var(--color-primary)', color: '#fff' }
          : { background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-surface-border)' }}>
        {label}
      </button>
    )
  }

  const dateInput = (key, value, label) => (
    <label className="flex flex-col gap-1 text-xs font-medium" style={{ color: 'var(--color-text-muted)' }}>
      {label}
      <input type="date" value={value} max={key === 'from' && to ? to : undefined} min={key === 'to' && from ? from : undefined}
        onChange={(e) => setFilter(key, e.target.value)}
        className="min-h-[44px] px-3 rounded-2xl text-sm"
        style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-surface-border)' }} />
    </label>
  )

  return (
    <div className="max-w-2xl mx-auto px-6 py-8">
      <Link to="/write" className="inline-flex items-center gap-1.5 text-sm mb-4 min-h-[44px]" style={{ color: 'var(--color-primary)' }}>
        <ArrowLeft size={14} aria-hidden="true" /> {t('pastEntries.backToWrite')}
      </Link>
      <header className="mb-6">
        <h1 className="text-2xl font-bold" style={{ color: 'var(--color-text)', letterSpacing: '-0.02em' }}>{t('pastEntries.title')}</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.subtitle')}</p>
      </header>

      <div className="flex flex-col gap-4 mb-8">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('pastEntries.sourceFilter')}>
          {chip('', t('pastEntries.sourceAll'))}
          {SOURCES.map((s) => chip(s, t(`pastEntries.${SOURCE_STYLE[s].key}`)))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {dateInput('from', from, t('pastEntries.from'))}
          {dateInput('to', to, t('pastEntries.to'))}
          <label className="flex flex-col gap-1 text-xs font-medium" style={{ color: 'var(--color-text-muted)' }}>
            {t('pastEntries.moodFilter')}
            <select value={moodValue} onChange={(e) => setMoodFilter(e.target.value)}
              aria-describedby={moodValue ? 'mood-filter-note' : undefined}
              className="min-h-[44px] px-3 rounded-2xl text-sm"
              style={{ background: 'var(--color-surface)', color: 'var(--color-text)', border: '1px solid var(--color-surface-border)' }}>
              <option value="">{t('pastEntries.moodAny')}</option>
              <optgroup label={t('pastEntries.moodGroupRating')}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={`rating:${n}`}>{t('pastEntries.ratingOption', { value: n })}</option>)}
              </optgroup>
              <optgroup label={t('pastEntries.moodGroupStudio')}>
                {STUDIO_MOODS.map((m) => <option key={m} value={`mood:${m}`}>{t(`pastEntries.moods.${m}`)}</option>)}
              </optgroup>
            </select>
          </label>
          {filtered && (
            <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })}
              className="min-h-[44px] px-4 rounded-2xl text-sm" style={{ color: 'var(--color-primary)' }}>
              {t('pastEntries.clearFilters')}
            </button>
          )}
        </div>
        {moodValue && (
          <p id="mood-filter-note" className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.moodFilterNote')}</p>
        )}
      </div>

      <div role="status" aria-live="polite" className="sr-only">
        {status === 'ready' ? t('pastEntries.resultCount', { count: total }) : ''}
      </div>

      {status === 'loading' && <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.loading')}</p>}
      {status === 'error' && (
        <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
          {t('pastEntries.error')}{' '}
          <button type="button" onClick={() => load(1)} className="underline min-h-[44px]" style={{ color: 'var(--color-primary)' }}>{t('pastEntries.retry')}</button>
        </p>
      )}
      {status !== 'loading' && status !== 'error' && items.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{filtered ? t('pastEntries.emptyFiltered') : t('pastEntries.empty')}</p>
      )}

      {items.length > 0 && status !== 'loading' && <EntryTimeline items={items} />}

      {hasMore && status !== 'loading' && (
        <div className="flex justify-center">
          <button type="button" onClick={() => load(page + 1)} disabled={status === 'more'}
            className="min-h-[44px] px-6 rounded-2xl text-sm font-medium disabled:opacity-60"
            style={{ background: 'color-mix(in srgb, var(--color-primary) 10%, transparent)', color: 'var(--color-primary)' }}>
            {status === 'more' ? t('pastEntries.loading') : t('pastEntries.loadMore')}
          </button>
        </div>
      )}
    </div>
  )
}
