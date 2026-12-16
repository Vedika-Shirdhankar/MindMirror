// src/home/DashboardParts.jsx — parts that used to sit on the Dashboard, moved (not deleted)
// to their new homes (owner's decision 2026-12-15: trim Home to 4 cards):
//   Insights → Week:   WeeklyMoodSection (weekly mood chart + "progress, not perfection" bars)
//   Insights → Month:  Smart Mood Calendar (component unchanged, imported directly there)
//   Companion → Tools: CalmShortcuts, MindfulnessVideos, ThoughtToCarryCard
// Markup and data are the same as on the old Dashboard. The one addition: the weekly chart
// says that its numbers are the AI's distress score where there is one.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { AreaChart, Area, XAxis, Tooltip, ResponsiveContainer } from 'recharts'
import { Wind, Flower2, Gamepad2, NotebookPen } from 'lucide-react'
import { format, subDays, parseISO } from 'date-fns'
import * as api from '../lib/api.js'

export function SkeletonBlock({ className }) {
  return <div className={`animate-pulse rounded-standard bg-surface ${className}`} />
}

export function CardShell({ children, className = '' }) {
  return (
    <div className={`wellness-card rounded-[24px] p-5 bg-white/65 backdrop-blur-xl ${className}`}>
      {children}
    </div>
  )
}

export function buildWeekData(entries) {
  const days = []
  for (let i = 6; i >= 0; i--) {
    const date = subDays(new Date(), i)
    const key = format(date, 'yyyy-MM-dd')
    const dayEntries = entries.filter(e => format(parseISO(e.date), 'yyyy-MM-dd') === key)
    const avg = dayEntries.length
      ? Math.round((dayEntries.reduce((s, e) => s + (e.mood_score ?? e.mood ?? 5), 0) / dayEntries.length) * 10) / 10
      : null
    days.push({ label: format(date, 'EEEEE'), fullLabel: format(date, 'EEE, MMM d'), distress: avg })
  }
  return days
}

function AiNote() {
  const { t } = useTranslation()
  return (
    <p className="flex flex-wrap items-center gap-2 text-[10px] text-text/50 mb-3">
      <span className="font-semibold px-2 py-0.5 rounded-full" style={{ background: 'rgba(239,159,39,0.16)', color: 'var(--color-text)' }}>
        {t('home.aiEstimate')}
      </span>
      {t('home.aiEstimateHint')}
    </p>
  )
}

export function WeeklyMoodCard({ entries, loading, weekData }) {
  const { t } = useTranslation()
  return (
    <CardShell className="mb-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-text/50 mb-1">{t('dashboard.weeklyMood')}</p>
      <p className="text-[10px] text-text/40 mb-2">Lower is calmer. Days without a reflection are left blank.</p>
      <AiNote />
      {loading ? (
        <SkeletonBlock className="h-40 w-full" />
      ) : entries.length === 0 ? (
        <div className="h-32 flex items-center justify-center text-xs text-text/40">
          Your weekly overview will appear once you've written a few reflections.
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={160}>
          <AreaChart data={weekData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="moodFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.35} />
                <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: 'var(--color-text-muted)' }} />
            <Tooltip
              contentStyle={{ background: 'var(--color-surface-solid, #1a1825)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 12 }}
              formatter={(v) => [v == null ? 'No entry' : `${v}/10`, 'Distress']}
              labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel || ''}
            />
            <Area type="monotone" dataKey="distress" stroke="var(--color-primary)" strokeWidth={2} fill="url(#moodFill)" connectNulls={false} dot={{ r: 3 }} />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </CardShell>
  )
}

export function WeekGlanceCard({ weekData }) {
  return (
    <CardShell className="bg-[#e8f0eb]/75">
      <p className="text-sm font-semibold text-text">Your progress, not perfection</p>
      <p className="text-xs text-text/50 mt-1">Every reflection is a small act of self-care.</p>
      <div className="flex items-end gap-2 h-20 mt-5">
        {weekData.map(({ distress, label }, index) => {
          const height = distress == null ? 12 : Math.max(18, Math.min(100, distress * 9))
          return <div key={`${label}-${index}`} className="flex-1 rounded-t-full bg-primary/20" style={{ height: `${height}%` }}><div className="h-2 rounded-full bg-primary/45" /></div>
        })}
      </div>
      <p className="text-[10px] text-text/40 mt-3">A gentle view of your week</p>
    </CardShell>
  )
}

// Insights → Week. Reads saved journal entries (GET /api/journal); no AI call.
export function WeeklyMoodSection() {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let mounted = true
    api.getEntries()
      .then(data => { if (mounted) setEntries(Array.isArray(data) ? data : []) })
      .catch(() => {})
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])
  const weekData = useMemo(() => buildWeekData(entries), [entries])
  return (
    <section className="sanctuary-dashboard grid grid-cols-1 lg:grid-cols-[1.3fr_.7fr] gap-4 mb-6 items-start">
      <WeeklyMoodCard entries={entries} loading={loading} weekData={weekData} />
      <WeekGlanceCard weekData={weekData} />
    </section>
  )
}

export function ThoughtToCarryCard() {
  return (
    <CardShell className="relative overflow-hidden bg-[#f8eee5]/75">
      <div className="absolute -right-8 -bottom-12 text-[110px] opacity-15" aria-hidden="true">🌿</div>
      <p className="text-[10px] uppercase tracking-[.18em] text-accent font-semibold mb-3">A thought to carry with you</p>
      <p className="font-serif text-2xl text-text leading-tight max-w-sm">“A peaceful mind creates a beautiful life.”</p>
      <p className="text-[11px] text-text/45 mt-4">Come back to this whenever you need a softer moment.</p>
    </CardShell>
  )
}

export function CalmShortcuts() {
  const navigate = useNavigate()
  const shortcuts = [
    { icon: Wind, label: 'Breathe & ground', desc: 'A guided moment to settle your body', color: '#EF9F27', to: '/companion/games?game=anxiety-monster' },
    { icon: Flower2, label: 'Gratitude Garden', desc: 'Notice something good, however small', color: '#5DCAA5', to: '/companion/games?game=gratitude-garden' },
    { icon: NotebookPen, label: 'Write a reflection', desc: 'Pour out whatever is on your mind', color: '#7F77DD', to: '/write/journal' },
    { icon: Gamepad2, label: 'Mind Games', desc: 'Two-minute resets for a racing mind', color: '#D4537E', to: '/companion/games' },
  ]
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
      {shortcuts.map(({ icon: Icon, label, desc, color, to }) => (
        <button
          key={label}
          onClick={() => navigate(to)}
          className="wellness-card text-left rounded-[22px] p-4 bg-white/65 hover:-translate-y-1 transition-all group"
        >
          <div className="w-9 h-9 rounded-2xl flex items-center justify-center mb-3 transition-transform group-hover:scale-110" style={{ background: `${color}20` }}>
            <Icon size={16} style={{ color }} />
          </div>
          <p className="text-xs font-semibold text-text mb-1">{label}</p>
          <p className="text-[10px] text-text/45 leading-relaxed">{desc}</p>
        </button>
      ))}
    </div>
  )
}

export function MindfulnessVideos() {
  return (
    <CardShell className="mt-4">
      <div className="flex items-center gap-2 mb-4">
        <Wind size={16} className="text-primary" />
        <h2 className="text-sm font-semibold text-text">Mindfulness & Meditation</h2>
      </div>
      <p className="text-xs text-text/50 mb-4">A collection of guided moments to help you find your center.</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
        {[
          { id: 'inpok4MKVLM', title: '5-Minute Meditation You Can Do Anywhere' },
          { id: 'syx3a1_LeFo', title: '10-Minute Meditation for Anxiety' },
          { id: 'ZToicYcHIOU', title: 'Daily Calm | 10 Minute Mindfulness' }
        ].map((video) => (
          <div key={video.id} className="rounded-2xl overflow-hidden bg-white/60 border border-white/80 shadow-sm hover:shadow-md transition-all">
            <iframe
              width="100%"
              height="140"
              src={`https://www.youtube.com/embed/${video.id}`}
              title={video.title}
              frameBorder="0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              className="w-full object-cover"
            />
            <div className="p-3">
              <p className="text-xs font-semibold text-text line-clamp-1">{video.title}</p>
            </div>
          </div>
        ))}
      </div>
    </CardShell>
  )
}
