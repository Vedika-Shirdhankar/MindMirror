// src/memory/Journeys.jsx — Temporal Memory Engine view: threads of related memories over time
import { useEffect, useState } from 'react'
import { Loader2, Route, Sparkles, Repeat } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import { Card, Chip, EmptyState, SourceChip, shortDate, useOpenMemory } from './MemoryShared.jsx'

export default function Journeys() {
  const openMemory = useOpenMemory()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { memoryApi.threads().then(setData).catch((e) => setError(e.message)) }, [])

  if (error) return <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>
  if (!data) return <div className="py-16 flex justify-center"><Loader2 className="animate-spin" size={20} /></div>

  return (
    <div className="flex flex-col gap-6">
      {data.recurringTopics.length > 0 && (
        <Card className="p-5">
          <div className="flex items-center gap-2 mb-3"><Repeat size={15} style={{ color: 'var(--color-primary)' }} /><span className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>Topics you keep coming back to</span></div>
          <div className="flex flex-wrap gap-2">
            {data.recurringTopics.map((t) => (
              <span key={t.topic} className="text-xs px-3 py-1.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--color-primary) 9%, transparent)', color: 'var(--color-text)' }}>
                <span className="capitalize">{t.topic}</span> <span style={{ color: 'var(--color-text-faint)' }}>· {t.days} days · {shortDate(t.first)} → {shortDate(t.last)}</span>
              </span>
            ))}
          </div>
        </Card>
      )}

      {data.threads.length === 0 ? (
        <EmptyState icon={Route} title="No journeys yet" body={`Journeys appear when at least three entries on different days are about the same thing. You have ${data.totalMemories} memories so far.`} />
      ) : data.threads.map((t) => (
        <Card key={t.id} className="p-6">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-1">
            <div>
              <h3 className="font-serif text-xl" style={{ color: 'var(--color-text)' }}>{t.label}</h3>
              <div className="text-xs mt-0.5" style={{ color: 'var(--color-text-faint)' }}>{t.memories.length} entries · {shortDate(t.from)} → {shortDate(t.to)}</div>
            </div>
            <div className="flex gap-1.5 flex-wrap">{t.sharedTopics.slice(0, 3).map((s) => <Chip key={s}>{s}</Chip>)}{t.aiLabelled && <Chip><Sparkles size={10} /> named by AI</Chip>}</div>
          </div>
          {t.summary && <p className="text-sm mb-4" style={{ color: 'var(--color-text-muted)' }}>{t.summary}</p>}
          {/* horizontal chronological strip */}
          <div className="relative mt-4 overflow-x-auto pb-2">
            <div className="absolute left-0 right-0 top-[11px] h-px" style={{ background: 'color-mix(in srgb, var(--color-primary) 35%, transparent)' }} />
            <ol className="relative flex gap-4 min-w-max">
              {t.memories.map((m) => (
                <li key={m.id} className="w-56">
                  <span className="block w-[11px] h-[11px] rounded-full mb-3 ml-1" style={{ background: 'var(--color-primary)', boxShadow: '0 0 0 4px var(--color-bg)', marginTop: 6 }} />
                  <button onClick={() => openMemory(m.sourceType, m.sourceId)} className="text-left w-full rounded-2xl p-3 transition-all hover:-translate-y-0.5" style={{ background: 'color-mix(in srgb, var(--color-text) 4%, transparent)' }}>
                    <div className="flex items-center gap-1.5 mb-1"><span className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>{shortDate(m.date)}</span><SourceChip type={m.sourceType} /></div>
                    <div className="text-xs line-clamp-4" style={{ color: 'var(--color-text-muted)' }}>{m.excerpt}</div>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </Card>
      ))}
      <p className="text-[11px] text-center" style={{ color: 'var(--color-text-faint)' }}>Journeys link entries only when their content is closely similar. Names are suggestions — the entries themselves are always your words.</p>
    </div>
  )
}
