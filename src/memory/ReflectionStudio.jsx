// src/memory/ReflectionStudio.jsx — daily / weekly / monthly / yearly reflections
import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Sparkles, Loader2, RefreshCw, Heart, CalendarDays } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import { localTodayIso } from '../dayframe/template.js'
import { Button, Card, Chip, EmptyState, SourceChip, shortDate, useOpenMemory } from './MemoryShared.jsx'

const PERIODS = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['year', 'Year']]

function shift(period, iso, dir) {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (period === 'day') dt.setUTCDate(dt.getUTCDate() + dir)
  if (period === 'week') dt.setUTCDate(dt.getUTCDate() + 7 * dir)
  if (period === 'month') dt.setUTCMonth(dt.getUTCMonth() + dir, 1)
  if (period === 'year') dt.setUTCFullYear(dt.getUTCFullYear() + dir, 0, 1)
  return dt.toISOString().slice(0, 10)
}

function rangeLabel(period, range) {
  if (!range) return ''
  const f = (iso, o) => new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, o)
  if (period === 'day') return f(range.from, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  if (period === 'week') return `${f(range.from, { day: 'numeric', month: 'short' })} – ${f(range.to, { day: 'numeric', month: 'short', year: 'numeric' })}`
  if (period === 'month') return f(range.from, { month: 'long', year: 'numeric' })
  return range.from.slice(0, 4)
}

function Bars({ items, max }) {
  const top = max || Math.max(1, ...items.map((i) => i.count))
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((i) => (
        <div key={i.label} className="grid grid-cols-[110px_1fr_28px] items-center gap-2 text-xs">
          <span className="truncate capitalize" style={{ color: 'var(--color-text-muted)' }}>{i.label}</span>
          <span className="h-2 rounded-full" style={{ background: 'color-mix(in srgb, var(--color-text) 6%, transparent)' }}>
            <span className="block h-2 rounded-full" style={{ width: `${(i.count / top) * 100}%`, background: 'var(--color-primary)', opacity: 0.75 }} />
          </span>
          <span className="tabular-nums text-right" style={{ color: 'var(--color-text-faint)' }}>{i.count}</span>
        </div>
      ))}
    </div>
  )
}

// Optional props (used by the Insights page; the Memory tab passes none and is unchanged):
//   period       — controlled period; the period tabs are hidden
//   insightsMode — read without AI (noAi), hide the Journal mood slider average
//                  (it includes a default 5 the user never chose), mark Topics as AI-tagged
export default function ReflectionStudio({ period: controlledPeriod, insightsMode = false } = {}) {
  const openMemory = useOpenMemory()
  const [ownPeriod, setPeriod] = useState('week')
  const period = controlledPeriod || ownPeriod
  const [date, setDate] = useState(localTodayIso())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    memoryApi.reflection(period, date, { noAi: insightsMode }).then((r) => alive && setData(r)).catch((e) => alive && setError(e.message)).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [period, date, insightsMode])

  const generate = async () => {
    setGenerating(true); setError('')
    try { setData(await memoryApi.generateReflection(period, date)) } catch (e) { setError(e.message) } finally { setGenerating(false) }
  }

  const sr = data?.selfReported
  const n = data?.narrative

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!controlledPeriod && <div className="flex p-1 rounded-2xl" style={{ background: 'color-mix(in srgb, var(--color-text) 6%, transparent)' }} role="tablist" aria-label="Reflection period">
          {PERIODS.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={period === k} onClick={() => setPeriod(k)} className="text-sm px-4 py-1.5 rounded-xl transition-all"
              style={{ background: period === k ? 'var(--color-bg)' : 'transparent', color: 'var(--color-text)', boxShadow: period === k ? '0 1px 6px rgba(0,0,0,0.08)' : 'none' }}>{l}</button>
          ))}
        </div>}
        <div className="flex items-center gap-2">
          <button className="p-2 rounded-full hover:bg-black/5" onClick={() => setDate((d) => shift(period, d, -1))} aria-label="Previous period"><ChevronLeft size={16} /></button>
          <span className="font-serif text-lg min-w-[180px] text-center" style={{ color: 'var(--color-text)' }}>{rangeLabel(period, data?.range)}</span>
          <button className="p-2 rounded-full hover:bg-black/5 disabled:opacity-30" onClick={() => setDate((d) => shift(period, d, 1))} disabled={data?.range?.to >= localTodayIso()} aria-label="Next period"><ChevronRight size={16} /></button>
        </div>
      </div>

      {error && <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>}
      {loading ? (
        <div className="py-16 flex justify-center"><Loader2 className="animate-spin" size={20} style={{ color: 'var(--color-text-faint)' }} /></div>
      ) : !data || data.counts.memories === 0 ? (
        <EmptyState icon={CalendarDays} title="Nothing written in this period" body="Reflections are built only from what you've actually written, so there's nothing to reflect on here yet." />
      ) : (
        <div className="grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-5 items-start">
          {/* AI reflection */}
          <Card className="p-6" style={{ background: 'linear-gradient(160deg, color-mix(in srgb, var(--color-primary) 7%, var(--color-surface)) 0%, var(--color-surface) 60%)' }}>
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2"><Sparkles size={16} style={{ color: 'var(--color-primary)' }} /><h3 className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>Your {period} in reflection</h3></div>
              {n && <Chip>AI-generated · cited</Chip>}
            </div>
            {!n ? (
              <div className="py-6 text-center">
                <p className="text-sm mb-4 max-w-sm mx-auto" style={{ color: 'var(--color-text-muted)' }}>
                  Write a reflection from your {data.counts.memories} entr{data.counts.memories === 1 ? 'y' : 'ies'} this {period}. Every point links back to what you wrote.
                </p>
                <Button onClick={generate} disabled={generating}>{generating ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {generating ? 'Reflecting…' : 'Create reflection'}</Button>
              </div>
            ) : (
              <div className="flex flex-col gap-5">
                {data.narrativeStatus === 'stale' && (
                  <div className="flex items-center justify-between gap-2 text-xs p-2.5 rounded-xl" style={{ background: 'rgba(217,130,43,0.09)', color: '#8A5210' }}>
                    Entries changed since this was written.
                    <button onClick={generate} disabled={generating} className="flex items-center gap-1 font-medium"><RefreshCw size={12} className={generating ? 'animate-spin' : ''} /> Refresh</button>
                  </div>
                )}
                {n.overview && <p className="text-[15px] leading-7" style={{ color: 'var(--color-text)' }}>{n.overview}</p>}
                {data.sections.map(({ key, label }) => {
                  const sec = n.sections[key]
                  if (!sec?.items?.length) return null
                  return (
                    <div key={key}>
                      <div className="text-[11px] uppercase tracking-[0.14em] mb-2" style={{ color: 'var(--color-text-faint)' }}>{label}</div>
                      <ul className="flex flex-col gap-2">
                        {sec.items.map((it, i) => (
                          <li key={i} className="text-sm leading-6" style={{ color: 'var(--color-text)' }}>
                            {it.text}{' '}
                            {it.sources.map((s) => (
                              <button key={s.id} onClick={() => openMemory(s.sourceType, s.sourceId)}
                                className="text-[10px] px-1.5 py-0.5 rounded-full mr-1 align-middle" style={{ background: 'color-mix(in srgb, var(--color-primary) 10%, transparent)', color: 'var(--color-primary)' }}>
                                {shortDate(s.date)}
                              </button>
                            ))}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )
                })}
                {n.emotionalPatternChanges && (
                  <div>
                    <div className="text-[11px] uppercase tracking-[0.14em] mb-2" style={{ color: 'var(--color-text-faint)' }}>Changes in what you reported feeling</div>
                    <p className="text-sm" style={{ color: 'var(--color-text)' }}>{n.emotionalPatternChanges}</p>
                  </div>
                )}
                <p className="text-[11px]" style={{ color: 'var(--color-text-faint)' }}>
                  Based on {n.entriesUsed} of {n.entriesInPeriod} entries. {n.droppedUncitedItems ? `${n.droppedUncitedItems} unsupported point${n.droppedUncitedItems === 1 ? ' was' : 's were'} removed. ` : ''}{data.disclaimer}
                </p>
              </div>
            )}
          </Card>

          {/* Facts */}
          <div className="flex flex-col gap-4">
            <Card className="p-5">
              <div className="grid grid-cols-3 gap-2 text-center">
                {[[data.counts.memories, 'entries'], [data.counts.daysWithEntries, 'days'], [data.counts.achievementsMentioned, 'wins noted']].map(([v, l]) => (
                  <div key={l}><div className="text-2xl font-light" style={{ color: 'var(--color-text)' }}>{v}</div><div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--color-text-faint)' }}>{l}</div></div>
                ))}
              </div>
            </Card>
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-3"><Heart size={14} style={{ color: 'var(--color-accent)' }} /><span className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>What you reported feeling</span></div>
              {sr.feelings.length || sr.moodSlider || sr.studioMoods.length || sr.averageDayRating ? (
                <div className="flex flex-col gap-3">
                  {sr.feelings.length > 0 && <div className="flex flex-wrap gap-1.5">{sr.feelings.map((f) => <Chip key={f.label} tone="accent">{f.label} ×{f.count}</Chip>)}</div>}
                  {sr.studioMoods.length > 0 && <div className="flex flex-wrap gap-1.5">{sr.studioMoods.map((f) => <Chip key={f.label}>{f.label} ×{f.count}</Chip>)}</div>}
                  <div className="text-xs flex flex-wrap gap-x-4 gap-y-1" style={{ color: 'var(--color-text-muted)' }}>
                    {sr.averageDayRating != null && <span>Day rating avg <strong>{sr.averageDayRating}/5</strong></span>}
                    {sr.moodSlider && !insightsMode && <span>Mood slider avg <strong>{sr.moodSlider.average}/10</strong> ({sr.moodSlider.count})</span>}
                  </div>
                  {data.emotionalChanges && (data.emotionalChanges.more.length > 0 || data.emotionalChanges.less.length > 0) && (
                    <div className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                      {data.emotionalChanges.more.length > 0 && <div>More than last {period}: {data.emotionalChanges.more.map((m) => m.feeling).join(', ')}</div>}
                      {data.emotionalChanges.less.length > 0 && <div>Less than last {period}: {data.emotionalChanges.less.map((m) => m.feeling).join(', ')}</div>}
                    </div>
                  )}
                </div>
              ) : <p className="text-xs" style={{ color: 'var(--color-text-faint)' }}>No feelings recorded this {period} — that's fine.</p>}
              <p className="text-[10px] mt-3" style={{ color: 'var(--color-text-faint)' }}>{sr.note}</p>
            </Card>
            {data.topics.length > 0 && <Card className="p-5"><div className="text-sm font-medium mb-3 flex items-center gap-2" style={{ color: 'var(--color-text)' }}>Topics{insightsMode && <Chip>Includes AI-tagged themes</Chip>}</div><Bars items={data.topics.slice(0, 6)} /></Card>}
            {data.activities.length > 0 && <Card className="p-5"><div className="text-sm font-medium mb-3" style={{ color: 'var(--color-text)' }}>Activities</div><Bars items={data.activities.slice(0, 6)} /></Card>}
            <Card className="p-5">
              <div className="text-sm font-medium mb-3" style={{ color: 'var(--color-text)' }}>Entries</div>
              <div className="flex flex-col gap-1 max-h-72 overflow-y-auto">
                {data.timeline.map((m) => (
                  <button key={m.id} onClick={() => openMemory(m.sourceType, m.sourceId)} className="text-left flex items-center gap-2 text-xs px-2 py-1.5 rounded-lg hover:bg-black/[0.03]">
                    <span className="tabular-nums w-20 flex-shrink-0" style={{ color: 'var(--color-text-faint)' }}>{shortDate(m.date)}</span>
                    <SourceChip type={m.sourceType} />
                    <span className="truncate" style={{ color: 'var(--color-text)' }}>{m.title}</span>
                  </button>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  )
}
