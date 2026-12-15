// src/memory/LifeInNumbers.jsx — counts straight from your records (no estimates, no AI)
import { useEffect, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts'
import { Loader2, Flame, BookOpen, NotebookPen, Video, PenLine, Archive } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import { Card, Chip, SOURCE_META } from './MemoryShared.jsx'

function Stat({ icon: Icon, value, label, sub }) {
  return (
    <div className="flex flex-col gap-1">
      <Icon size={15} style={{ color: 'var(--color-primary)' }} />
      <div className="text-3xl font-light tabular-nums" style={{ color: 'var(--color-text)', letterSpacing: '-0.02em' }}>{value}</div>
      <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--color-text-faint)' }}>{label}</div>
      {sub && <div className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>{sub}</div>}
    </div>
  )
}

function RankList({ items, empty }) {
  if (!items.length) return <p className="text-xs" style={{ color: 'var(--color-text-faint)' }}>{empty}</p>
  const max = items[0].count
  return (
    <ol className="flex flex-col gap-2">
      {items.map((i, n) => (
        <li key={i.label} className="grid grid-cols-[18px_1fr_32px] items-center gap-2 text-sm">
          <span className="text-[11px] tabular-nums" style={{ color: 'var(--color-text-faint)' }}>{n + 1}</span>
          <span className="relative">
            <span className="absolute inset-y-0 left-0 rounded-md" style={{ width: `${(i.count / max) * 100}%`, background: 'color-mix(in srgb, var(--color-primary) 11%, transparent)' }} />
            <span className="relative px-2 py-0.5 block capitalize truncate" style={{ color: 'var(--color-text)' }}>{i.label}</span>
          </span>
          <span className="text-xs tabular-nums text-right" style={{ color: 'var(--color-text-muted)' }}>{i.count}</span>
        </li>
      ))}
    </ol>
  )
}

function Histogram({ data, label }) {
  const total = data.reduce((a, b) => a + b.count, 0)
  if (!total) return null
  return (
    <div>
      <div className="text-xs mb-1" style={{ color: 'var(--color-text-muted)' }}>{label} <span style={{ color: 'var(--color-text-faint)' }}>· {total}</span></div>
      <div style={{ height: 90 }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 0, left: -30, bottom: 0 }}>
            <XAxis dataKey="value" tick={{ fontSize: 10, fill: 'var(--color-text-faint)' }} axisLine={false} tickLine={false} />
            <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: 'var(--color-text-faint)' }} axisLine={false} tickLine={false} />
            <Tooltip cursor={{ fill: 'rgba(127,127,127,0.08)' }} formatter={(v) => [v, 'entries']} labelFormatter={(l) => `Value ${l}`} />
            <Bar dataKey="count" fill="var(--color-accent)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

export default function LifeInNumbers() {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { memoryApi.numbers().then(setD).catch((e) => setError(e.message)) }, [])
  if (error) return <Card className="p-5 text-sm" style={{ color: '#B4413C' }}>Life in Numbers couldn't load: {error}</Card>
  if (!d) return <Card className="p-10 flex justify-center"><Loader2 className="animate-spin" size={18} /></Card>

  const monthly = d.monthly.map((m) => ({ ...m, label: new Date(`${m.month}-15T12:00:00`).toLocaleDateString(undefined, { month: 'short' }) }))
  return (
    <section className="flex flex-col gap-4" aria-labelledby="life-in-numbers">
      <div className="flex items-end justify-between flex-wrap gap-2">
        <div>
          <div className="text-[11px] uppercase tracking-[0.16em]" style={{ color: 'var(--color-text-faint)' }}>Counted from your records</div>
          <h2 id="life-in-numbers" className="font-serif text-2xl" style={{ color: 'var(--color-text)' }}>Life in Numbers</h2>
        </div>
        {d.frequency.firstEntry && <Chip>Since {new Date(`${d.frequency.firstEntry}T12:00:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Chip>}
      </div>

      <Card className="p-6 grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-6">
        <Stat icon={Archive} value={d.totals.allMemories} label="Memories" sub={`${d.totals.wordsWritten.toLocaleString()} words`} />
        <Stat icon={BookOpen} value={d.totals.journalEntries} label="Journal entries" />
        <Stat icon={NotebookPen} value={d.totals.dayframeEntries} label="Handwritten" sub={`${d.totals.handwrittenPagesPreserved} pages kept`} />
        <Stat icon={Video} value={d.totals.videoReflections} label="Videos" />
        <Stat icon={PenLine} value={d.totals.studioPages} label="Studio pages" />
        <Stat icon={Flame} value={d.frequency.current} label="Day streak" sub={`Longest ${d.frequency.longest}`} />
      </Card>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-2">
            <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>Monthly activity</div>
            <div className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{d.frequency.entriesPerWeek}/week · {d.frequency.last30Days} of last 30 days</div>
          </div>
          <div style={{ height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly} margin={{ top: 8, right: 0, left: -24, bottom: 0 }}>
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--color-text-faint)' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'var(--color-text-faint)' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'rgba(127,127,127,0.08)' }} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
                {Object.entries(SOURCE_META).map(([k, m], i, arr) => (
                  <Bar key={k} dataKey={k} name={m.label} stackId="a" fill={m.color} radius={i === arr.length - 1 ? [4, 4, 0, 0] : [0, 0, 0, 0]} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-sm font-medium mb-3" style={{ color: 'var(--color-text)' }}>Goals</div>
          <div className="grid grid-cols-2 gap-3 mb-3">
            <Stat icon={Archive} value={d.goals.entriesMentioningGoals} label="Entries with goals" />
            <Stat icon={Archive} value={d.goals.entriesMentioningAchievements} label="Entries with wins" />
          </div>
          {d.goals.nextStepsSet > 0 ? (
            <div className="text-sm" style={{ color: 'var(--color-text)' }}>{d.goals.nextStepsCompleted} of {d.goals.nextStepsSet} next steps completed</div>
          ) : <p className="text-[11px]" style={{ color: 'var(--color-text-faint)' }}>{d.goals.note}</p>}
        </Card>
      </div>

      <div className="grid md:grid-cols-3 gap-4">
        <Card className="p-5"><div className="text-sm font-medium mb-3" style={{ color: 'var(--color-text)' }}>Most documented topics</div><RankList items={d.topTopics} empty="Topics appear after your entries are analysed." /></Card>
        <Card className="p-5"><div className="text-sm font-medium mb-3" style={{ color: 'var(--color-text)' }}>Frequently recorded activities</div><RankList items={d.topActivities} empty="Activities come from DayFrame pages and coping strategies you tag." /></Card>
        <Card className="p-5 flex flex-col gap-4">
          <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>Mood you reported</div>
          <Histogram data={d.selfReportedMood.journalMoodSlider} label="Journal mood slider (1–10)" />
          <Histogram data={d.selfReportedMood.dayframeDayRating} label="DayFrame day rating (1–5)" />
          {d.selfReportedMood.studioMoods.length > 0 && <div className="flex flex-wrap gap-1.5">{d.selfReportedMood.studioMoods.map((m) => <Chip key={m.label}>{m.label} ×{m.count}</Chip>)}</div>}
          <p className="text-[10px]" style={{ color: 'var(--color-text-faint)' }}>{d.selfReportedMood.note}</p>
        </Card>
      </div>
    </section>
  )
}
