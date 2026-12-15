// src/dayframe/components/HomeSections.jsx — calendar, insights, search, memory cards, dialogs
import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Search, Sparkles, Loader2, ShieldCheck, Tablet, FileImage, X, Printer, Download } from 'lucide-react'
import { BarChart, Bar, XAxis, YAxis, ResponsiveContainer, Tooltip, Cell } from 'recharts'
import * as api from '../../lib/api.js'
import { drawPage, PAGE, downloadTemplatePdf, printTemplatePdf, userTimezone, localTodayIso } from '../template.js'
import { AuthImage, Button, Card, Chip, Modal, SectionTitle, formatJournalDate } from './ui.jsx'

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

// ─── Calendar ─────────────────────────────────────────────────────────────────

export function DayFrameCalendar({ onOpenEntry, refreshKey }) {
  const now = new Date()
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() + 1 })
  const [days, setDays] = useState({})
  const [loading, setLoading] = useState(true)
  const [picked, setPicked] = useState(null)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api.getDayFrameCalendar(ym.y, ym.m)
      .then((r) => alive && setDays(r.days || {}))
      .catch(() => alive && setDays({}))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [ym, refreshKey])

  const first = new Date(ym.y, ym.m - 1, 1)
  const offset = (first.getDay() + 6) % 7
  const count = new Date(ym.y, ym.m, 0).getDate()
  const today = localTodayIso()
  const cells = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)]
  const iso = (d) => `${ym.y}-${String(ym.m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const shift = (n) => setYm(({ y, m }) => { const d = new Date(y, m - 1 + n, 1); return { y: d.getFullYear(), m: d.getMonth() + 1 } })
  const pickedDay = picked && days[picked]

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>{first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3>
        <div className="flex items-center gap-1">
          {loading && <Loader2 size={14} className="animate-spin mr-1" style={{ color: 'var(--color-text-faint)' }} />}
          <button className="p-1.5 rounded-full hover:bg-black/5" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft size={16} /></button>
          <button className="p-1.5 rounded-full hover:bg-black/5" onClick={() => shift(1)} aria-label="Next month"><ChevronRight size={16} /></button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((w) => <div key={w} className="text-[10px] uppercase tracking-wider pb-1" style={{ color: 'var(--color-text-faint)' }}>{w}</div>)}
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />
          const key = iso(d)
          const day = days[key]
          const verified = day?.entries.some((e) => e.userVerified)
          const draft = day && !verified
          return (
            <button
              key={key}
              onClick={() => (day ? (day.entries.length === 1 ? onOpenEntry(day.entries[0]._id) : setPicked(key)) : null)}
              className="relative aspect-square rounded-xl text-xs flex flex-col items-center justify-center transition-all"
              style={{
                background: verified ? 'color-mix(in srgb, var(--color-primary) 14%, transparent)' : draft ? 'rgba(217,130,43,0.10)' : 'transparent',
                color: day ? 'var(--color-text)' : 'var(--color-text-faint)',
                outline: key === today ? '1.5px solid var(--color-primary)' : 'none',
                cursor: day ? 'pointer' : 'default',
                fontWeight: day ? 600 : 400,
              }}
              aria-label={`${formatJournalDate(key)}${day ? `, ${day.entries.length} entr${day.entries.length === 1 ? 'y' : 'ies'}` : ''}`}
            >
              {d}
              {day && <span className="absolute bottom-1 w-1 h-1 rounded-full" style={{ background: verified ? 'var(--color-primary)' : '#D9822B' }} />}
            </button>
          )
        })}
      </div>
      <div className="flex gap-3 mt-3 text-[11px]" style={{ color: 'var(--color-text-faint)' }}>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: 'var(--color-primary)' }} /> Saved</span>
        <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: '#D9822B' }} /> Waiting for review</span>
      </div>
      <Modal open={Boolean(pickedDay)} onClose={() => setPicked(null)} title={picked ? formatJournalDate(picked) : ''}>
        <div className="flex flex-col gap-2">
          {pickedDay?.entries.map((e) => (
            <button key={e._id} onClick={() => { setPicked(null); onOpenEntry(e._id) }} className="flex items-center gap-3 p-2 rounded-2xl text-left hover:bg-black/5">
              {e.thumbnailUrl && <AuthImage src={e.thumbnailUrl} alt="" className="w-12 h-16 object-cover rounded-lg" />}
              <div className="min-w-0">
                <div className="text-sm truncate" style={{ color: 'var(--color-text)' }}>{e.summary || e.highlightsPreview || 'Handwritten entry'}</div>
                <div className="text-xs" style={{ color: 'var(--color-text-faint)' }}>{e.userVerified ? 'Saved' : 'Waiting for review'} · {e.inputMethod}</div>
              </div>
            </button>
          ))}
        </div>
      </Modal>
    </Card>
  )
}

// ─── Insights ─────────────────────────────────────────────────────────────────

export function InsightsPanel({ refreshKey, aiEnabled }) {
  const [period, setPeriod] = useState('week')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [narrativeLoading, setNarrativeLoading] = useState(false)

  useEffect(() => {
    let alive = true
    setLoading(true)
    api.getDayFrameAnalytics({ period, timezone: userTimezone() })
      .then((r) => alive && setData(r))
      .catch(() => alive && setData(null))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [period, refreshKey])

  const generate = async () => {
    setNarrativeLoading(true)
    try {
      const r = await api.getDayFrameAnalytics({ period, timezone: userTimezone(), narrative: true })
      setData(r)
    } finally {
      setNarrativeLoading(false)
    }
  }

  const ratings = useMemo(() => (data?.selfReported?.dayRatings || []).map((r) => ({
    ...r, label: new Date(`${r.date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
  })), [data])

  return (
    <Card className="p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>Your {period}</h3>
        <div className="flex p-1 rounded-xl" style={{ background: 'color-mix(in srgb, var(--color-text) 7%, transparent)' }}>
          {['week', 'month'].map((p) => (
            <button key={p} onClick={() => setPeriod(p)} className="text-xs px-3 py-1 rounded-lg capitalize"
              style={{ background: period === p ? 'var(--color-bg)' : 'transparent', boxShadow: period === p ? '0 1px 4px rgba(0,0,0,0.08)' : 'none', color: 'var(--color-text)' }}>
              {p}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="py-10 flex justify-center"><Loader2 className="animate-spin" size={18} style={{ color: 'var(--color-text-faint)' }} /></div>
      ) : !data || !data.totals?.entries ? (
        <p className="text-sm py-6 text-center" style={{ color: 'var(--color-text-faint)' }}>No saved entries this {period} yet. Patterns appear once you've written a few pages.</p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            {[[data.totals.daysJournaled, 'days written'], [data.totals.checkInsReported, 'check-ins'], [data.selfReported.averageDayRating ?? '—', 'avg. day rating']].map(([v, l]) => (
              <div key={l} className="rounded-2xl py-3" style={{ background: 'color-mix(in srgb, var(--color-text) 7%, transparent)' }}>
                <div className="text-xl font-light" style={{ color: 'var(--color-text)' }}>{v}</div>
                <div className="text-[10px] uppercase tracking-wider" style={{ color: 'var(--color-text-faint)' }}>{l}</div>
              </div>
            ))}
          </div>

          {ratings.length > 1 && (
            <div>
              <div className="text-xs mb-1" style={{ color: 'var(--color-text-muted)' }}>Your day ratings (1–5)</div>
              <div style={{ height: 110 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={ratings} margin={{ top: 4, right: 0, left: -28, bottom: 0 }}>
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--color-text-faint)' }} axisLine={false} tickLine={false} />
                    <YAxis domain={[0, 5]} ticks={[1, 3, 5]} tick={{ fontSize: 10, fill: 'var(--color-text-faint)' }} axisLine={false} tickLine={false} />
                    <Tooltip cursor={{ fill: 'color-mix(in srgb, var(--color-text) 7%, transparent)' }} formatter={(v) => [`${v}/5`, 'Your rating']} />
                    <Bar dataKey="rating" radius={[6, 6, 0, 0]}>
                      {ratings.map((r) => <Cell key={r.date} fill="var(--color-primary)" fillOpacity={0.35 + r.rating * 0.13} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {data.selfReported.topFeelings.length > 0 && (
            <div>
              <div className="text-xs mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Feelings you wrote down</div>
              <div className="flex flex-wrap gap-1.5">{data.selfReported.topFeelings.map((f) => <Chip key={f.label} tone="accent">{f.label} <span className="opacity-60">×{f.count}</span></Chip>)}</div>
            </div>
          )}
          {data.topActivities.length > 0 && (
            <div>
              <div className="text-xs mb-1.5" style={{ color: 'var(--color-text-muted)' }}>What you spent time on</div>
              <div className="flex flex-wrap gap-1.5">{data.topActivities.slice(0, 8).map((a) => <Chip key={a.label}>{a.label} <span className="opacity-60">×{a.count}</span></Chip>)}</div>
            </div>
          )}
          {data.gratitude.length > 0 && (
            <div>
              <div className="text-xs mb-1.5" style={{ color: 'var(--color-text-muted)' }}>Gratitude</div>
              <div className="flex flex-wrap gap-1.5">{data.gratitude.slice(0, 8).map((g) => <Chip key={g.label} tone="primary">{g.label}</Chip>)}</div>
            </div>
          )}

          <p className="text-[11px]" style={{ color: 'var(--color-text-faint)' }}>{data.selfReported.note}</p>

          {data.narrative ? (
            <div className="rounded-2xl p-4" style={{ background: 'color-mix(in srgb, var(--color-primary) 6%, transparent)' }}>
              <div className="flex items-center justify-between mb-2"><span className="text-xs font-semibold flex items-center gap-1.5" style={{ color: 'var(--color-primary)' }}><Sparkles size={12} /> AI overview</span><Chip>AI-generated</Chip></div>
              <p className="text-sm leading-6" style={{ color: 'var(--color-text)' }}>{data.narrative.summary}</p>
              {data.narrative.selfReportedEmotionalPatterns && <p className="text-sm mt-2" style={{ color: 'var(--color-text-muted)' }}>{data.narrative.selfReportedEmotionalPatterns}</p>}
              {data.narrative.recurringThemes?.length > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{data.narrative.recurringThemes.map((t) => <Chip key={t}>{t}</Chip>)}</div>}
              {data.narrative.possibleRecurringConcerns?.length > 0 && (
                <div className="mt-3 text-xs" style={{ color: 'var(--color-text-muted)' }}><strong>Came up more than once:</strong> {data.narrative.possibleRecurringConcerns.join(' · ')}</div>
              )}
              {data.narrative.gentleReflection && <p className="text-sm italic mt-3" style={{ color: 'var(--color-text-muted)' }}>{data.narrative.gentleReflection}</p>}
              <p className="text-[10px] mt-2" style={{ color: 'var(--color-text-faint)' }}>{data.disclaimer}</p>
            </div>
          ) : aiEnabled ? (
            <Button variant="soft" size="sm" onClick={generate} disabled={narrativeLoading}>
              {narrativeLoading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />} {narrativeLoading ? 'Reflecting…' : `Reflect on my ${period}`}
            </Button>
          ) : null}
          {data.narrativeError && <p className="text-xs" style={{ color: '#B4413C' }}>{data.narrativeError}</p>}
        </div>
      )}
    </Card>
  )
}

// ─── Search ───────────────────────────────────────────────────────────────────

const EXAMPLES = [
  'What did I write about my day last Monday?',
  'What were the difficult things I mentioned this week?',
  'What activities did I enjoy this month?',
  'Show me my reflections from December',
]

export function SearchPanel({ onOpenEntry }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const run = async (query) => {
    const text = (query ?? q).trim()
    if (!text) return
    setQ(text); setLoading(true); setError('')
    try { setRes(await api.searchDayFrame(text, userTimezone())) } catch (e) { setError(e.message) } finally { setLoading(false) }
  }

  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={(e) => { e.preventDefault(); run() }} className="flex items-center gap-2 p-1.5 pl-4 rounded-2xl"
        style={{ background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, color-mix(in srgb, var(--color-text) 14%, transparent))', boxShadow: '0 6px 24px rgba(0,0,0,0.05)' }}>
        <Search size={16} style={{ color: 'var(--color-text-faint)' }} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask your handwritten journal…" className="flex-1 bg-transparent outline-none text-sm py-2" style={{ color: 'var(--color-text)' }} aria-label="Search DayFrame entries" />
        {res && <button type="button" onClick={() => { setRes(null); setQ('') }} className="p-1.5 rounded-full hover:bg-black/5" aria-label="Clear search"><X size={14} /></button>}
        <Button size="sm" type="submit" disabled={loading || !q.trim()}>{loading ? <Loader2 size={13} className="animate-spin" /> : 'Search'}</Button>
      </form>
      {!res && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button key={ex} onClick={() => run(ex)} className="text-xs px-3 py-1.5 rounded-full transition-colors hover:opacity-80" style={{ background: 'color-mix(in srgb, var(--color-text) 7%, transparent)', color: 'var(--color-text-muted)' }}>{ex}</button>
          ))}
        </div>
      )}
      {error && <p className="text-xs" style={{ color: '#B4413C' }}>{error}</p>}
      {res && (
        <div className="flex flex-col gap-3">
          <div className="text-xs flex flex-wrap items-center gap-1.5" style={{ color: 'var(--color-text-faint)' }}>
            {res.total} result{res.total === 1 ? '' : 's'}
            {res.interpretation.dateRange && <Chip>{formatJournalDate(res.interpretation.dateRange.from, { day: 'numeric', month: 'short' })}{res.interpretation.dateRange.to !== res.interpretation.dateRange.from ? ` – ${formatJournalDate(res.interpretation.dateRange.to, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}</Chip>}
            {res.interpretation.sections.map((s) => <Chip key={s} tone="primary">{s}</Chip>)}
          </div>
          {res.results.length === 0 && <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Nothing found in your saved handwritten entries for that.</p>}
          {res.results.map((r) => (
            <button key={r._id} onClick={() => onOpenEntry(r._id)} className="text-left">
              <Card className="p-4 flex gap-4 hover:shadow-lg transition-shadow">
                {r.thumbnailUrl && <AuthImage src={r.thumbnailUrl} alt="" className="w-14 h-20 object-cover rounded-lg flex-shrink-0" />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold mb-1" style={{ color: 'var(--color-text)' }}>{formatJournalDate(r.journalDate)}</div>
                  {r.matches.map((m) => (
                    <div key={m.section} className="text-sm mb-1">
                      <span className="text-[11px] uppercase tracking-wider mr-1.5" style={{ color: 'var(--color-text-faint)' }}>{m.label}</span>
                      <span className="whitespace-pre-line line-clamp-3" style={{ color: 'var(--color-text-muted)' }}>{m.text}</span>
                    </div>
                  ))}
                </div>
              </Card>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ─── Memory card ──────────────────────────────────────────────────────────────

export function MemoryCard({ entry, onOpen, onEdit, index = 0 }) {
  const c = entry.structuredContent || {}
  const excerpt = c.highlights || c.positiveMoments || c.additionalText || (c.activities || []).join(', ')
  const tilt = [-1.2, 0.8, -0.5, 1.1][index % 4]
  return (
    <Card className="p-4 flex flex-col gap-3 group transition-all hover:-translate-y-0.5 hover:shadow-xl">
      <button onClick={onOpen} className="relative rounded-xl overflow-hidden block" style={{ background: '#F6F1E8', transform: `rotate(${tilt}deg)`, boxShadow: '0 6px 20px rgba(60,40,30,0.12)' }} aria-label={`Open entry from ${formatJournalDate(entry.journalDate)}`}>
        {entry.pages?.[0] ? <AuthImage src={entry.pages[0].url} alt="" className="w-full h-40 object-cover object-top block" /> : <div className="h-40" />}
        <span className="absolute top-2 left-2"><Chip tone="neutral">{entry.inputMethod === 'tablet' ? <Tablet size={10} /> : <FileImage size={10} />}{entry.pages?.length > 1 ? ` ${entry.pages.length} pages` : ''}</Chip></span>
      </button>
      <div>
        <div className="text-[11px] uppercase tracking-[0.12em]" style={{ color: 'var(--color-text-faint)' }}>{formatJournalDate(entry.journalDate, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</div>
        {excerpt && <p className="text-sm mt-1 line-clamp-3" style={{ color: 'var(--color-text)', fontFamily: "'Fraunces', Georgia, serif" }}>{excerpt}</p>}
        {entry.aiAnalysis?.daily?.dailySummary && (
          <p className="text-xs mt-2 line-clamp-2 flex gap-1" style={{ color: 'var(--color-text-muted)' }}><Sparkles size={11} className="flex-shrink-0 mt-0.5" style={{ color: 'var(--color-primary)' }} />{entry.aiAnalysis.daily.dailySummary}</p>
        )}
      </div>
      {entry.categories?.length > 0 && <div className="flex flex-wrap gap-1">{entry.categories.slice(0, 3).map((t) => <Chip key={t}>{t}</Chip>)}</div>}
      <div className="flex gap-2 mt-auto">
        <Button size="sm" variant="soft" onClick={onOpen} className="flex-1">View</Button>
        <Button size="sm" variant="ghost" onClick={onEdit}>Edit</Button>
      </div>
    </Card>
  )
}

// ─── Dialogs ──────────────────────────────────────────────────────────────────

export function ConsentDialog({ open, onAccept, onManual, onClose }) {
  return (
    <Modal open={open} onClose={onClose} title="Read your handwriting with AI?">
      <div className="flex flex-col gap-3 text-sm" style={{ color: 'var(--color-text-muted)' }}>
        <p>To turn your handwriting into text, MindMirror sends the page images to <strong>Google Gemini</strong> for recognition.</p>
        <ul className="space-y-1.5 pl-1">
          <li className="flex gap-2"><ShieldCheck size={15} className="flex-shrink-0 mt-0.5" style={{ color: 'var(--color-primary)' }} /> Your pages are stored encrypted and privately — never at a public link.</li>
          <li className="flex gap-2"><ShieldCheck size={15} className="flex-shrink-0 mt-0.5" style={{ color: 'var(--color-primary)' }} /> You review and correct everything before anything is analysed.</li>
          <li className="flex gap-2"><ShieldCheck size={15} className="flex-shrink-0 mt-0.5" style={{ color: 'var(--color-primary)' }} /> Emotions are never guessed from how your handwriting looks.</li>
        </ul>
        <p className="text-xs">You can change this any time in DayFrame settings, or type your entry yourself instead.</p>
      </div>
      <div className="flex flex-wrap justify-end gap-2 mt-5">
        <Button variant="ghost" onClick={onManual}>I'll type it myself</Button>
        <Button onClick={onAccept}>Allow & read my page</Button>
      </div>
    </Modal>
  )
}

export function SettingsDialog({ open, onClose, settings, onChange }) {
  const [saving, setSaving] = useState(null)
  const toggle = async (key) => {
    setSaving(key)
    try { await onChange({ [key]: !settings.aiConsent[key] }) } finally { setSaving(null) }
  }
  const Row = ({ k, title, desc }) => (
    <label className="flex items-start justify-between gap-4 p-3 rounded-2xl cursor-pointer hover:bg-black/[0.02]">
      <div>
        <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>{title}</div>
        <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-muted)' }}>{desc}</div>
      </div>
      <input type="checkbox" className="mt-1 w-4 h-4" style={{ accentColor: 'var(--color-primary)' }} checked={Boolean(settings?.aiConsent?.[k])} disabled={saving === k} onChange={() => toggle(k)} />
    </label>
  )
  return (
    <Modal open={open} onClose={onClose} title="DayFrame & AI">
      {settings && (
        <div className="flex flex-col gap-1">
          <Row k="dayFrameExtraction" title="Handwriting recognition" desc="Send page images to Google Gemini to convert handwriting to text. When off, you type your entries yourself." />
          <Row k="dayFrameAnalysis" title="Reflections & insights" desc="After you confirm an entry, analyse it with MindMirror's AI (Gemini reflections, DistilBERT language signal, semantic search). When off, entries are still saved, searchable by keyword, and shown in your calendar." />
          {!settings.aiAvailable && <p className="text-xs mt-2 px-3" style={{ color: '#9A5A12' }}>AI is not configured on this server right now.</p>}
        </div>
      )}
    </Modal>
  )
}

export function TemplateDialog({ open, onClose }) {
  const [imgs, setImgs] = useState([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    const render = () => {
      setImgs(['template-1', 'template-2'].map((kind, i) => {
        const c = document.createElement('canvas')
        const scale = 3
        c.width = PAGE.w * scale; c.height = PAGE.h * scale
        drawPage(c.getContext('2d'), kind, scale, { pageNumber: i + 1, pageCount: 2 })
        return c.toDataURL('image/png')
      }))
    }
    render()
    document.fonts?.ready?.then(render)
  }, [open])
  const act = async (fn) => { setBusy(true); try { await fn() } finally { setBusy(false) } }
  return (
    <Modal open={open} onClose={onClose} title="Daily reflection template" wide>
      <p className="text-sm mb-4" style={{ color: 'var(--color-text-muted)' }}>Two A4 pages with nine gentle prompts. Print it, write by hand, then photograph or scan it into DayFrame.</p>
      <div className="grid sm:grid-cols-2 gap-4 mb-5">
        {imgs.map((src, i) => <img key={i} src={src} alt={`Template page ${i + 1}`} className="w-full rounded-lg" style={{ boxShadow: '0 8px 30px rgba(60,40,30,0.12)' }} />)}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={() => act(printTemplatePdf)} disabled={busy}><Printer size={15} /> Print</Button>
        <Button onClick={() => act(downloadTemplatePdf)} disabled={busy}><Download size={15} /> Download PDF</Button>
      </div>
    </Modal>
  )
}

export { SectionTitle }
