// src/memory/AskPast.jsx — "Talk to Your Past" conversation UI
import { useEffect, useRef, useState } from 'react'
import { Send, Loader2, Search, CalendarRange, FileText, Hash, BookMarked, ChevronDown, Info } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import { Card, Chip, SourceChip, shortDate, useOpenMemory } from './MemoryShared.jsx'

const EXAMPLES = [
  'What were my goals last month?',
  'What did I write about in November?',
  'What were my biggest achievements?',
  'Which activities did I enjoy?',
  'What challenges did I document this year?',
  'Have I written about exams before?',
]
const TOOL_META = {
  search_memories: { icon: Search, label: 'Searched memories' },
  get_memories_in_period: { icon: CalendarRange, label: 'Read a date range' },
  open_memory: { icon: FileText, label: 'Opened an entry' },
  list_recurring_topics: { icon: Hash, label: 'Checked recurring topics' },
  list_chapters: { icon: BookMarked, label: 'Checked chapters' },
}

function AnswerText({ text, sources, onOpen }) {
  const byRef = new Map(sources.map((s) => [s.ref, s]))
  const parts = String(text).split(/(\[M\d+\])/g)
  return (
    <p className="text-[15px] leading-7" style={{ color: 'var(--color-text)' }}>
      {parts.map((p, i) => {
        const m = p.match(/^\[(M\d+)\]$/)
        if (!m) return <span key={i}>{p}</span>
        const s = byRef.get(m[1])
        if (!s) return null
        const n = sources.indexOf(s) + 1
        return (
          <button key={i} onClick={() => onOpen(s)} title={`${shortDate(s.date)} — ${s.title}`}
            className="inline-flex items-center justify-center align-super text-[10px] font-semibold w-4 h-4 mx-0.5 rounded-full"
            style={{ background: 'var(--color-primary)', color: '#fff' }}>{n}</button>
        )
      })}
    </p>
  )
}

function Steps({ steps }) {
  const [open, setOpen] = useState(false)
  if (!steps?.length) return null
  return (
    <div className="mt-3">
      <button onClick={() => setOpen((v) => !v)} className="text-[11px] flex items-center gap-1" style={{ color: 'var(--color-text-faint)' }}>
        How I looked this up ({steps.length} step{steps.length === 1 ? '' : 's'}) <ChevronDown size={11} className={open ? 'rotate-180' : ''} />
      </button>
      {open && (
        <ol className="mt-2 flex flex-col gap-1">
          {steps.map((s, i) => {
            const meta = TOOL_META[s.tool] || { icon: Search, label: s.tool }
            const Icon = meta.icon
            const detail = s.args?.query ? `“${s.args.query}”` : s.args?.from ? `${s.args.from} → ${s.args.to}${s.args.focus ? ` · ${s.args.focus}` : ''}` : s.args?.ref || ''
            return (
              <li key={i} className="text-xs flex items-center gap-2" style={{ color: 'var(--color-text-muted)' }}>
                <Icon size={12} style={{ color: 'var(--color-primary)' }} /> {meta.label} {detail && <span className="opacity-70">{detail}</span>} <span className="opacity-60">→ {s.resultCount} found</span>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}

export default function AskPast() {
  const openMemory = useOpenMemory()
  const [turns, setTurns] = useState([]) // {role:'user'|'assistant', text, result?}
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const endRef = useRef(null)
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [turns, busy])

  const ask = async (question) => {
    const text = (question ?? q).trim()
    if (!text || busy) return
    setQ(''); setError('')
    const history = turns.map((t) => ({ role: t.role, text: t.text })).slice(-6)
    setTurns((t) => [...t, { role: 'user', text }])
    setBusy(true)
    try {
      const result = await memoryApi.ask(text, history)
      setTurns((t) => [...t, { role: 'assistant', text: result.answer, result }])
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const openSource = (s) => openMemory(s.sourceType, s.sourceId)

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_260px] gap-6">
      <div className="flex flex-col gap-4 min-h-[420px]">
        {turns.length === 0 && (
          <Card className="p-7">
            <div className="font-serif text-2xl mb-2" style={{ color: 'var(--color-text)' }}>Ask your past self</div>
            <p className="text-sm mb-5 max-w-lg" style={{ color: 'var(--color-text-muted)' }}>
              Ask anything about what you've written. MindMirror searches your journals, handwritten DayFrame pages, videos and Studio pages, then answers only from what it finds — with links to every entry it used.
            </p>
            <div className="flex flex-wrap gap-2">
              {EXAMPLES.map((ex) => (
                <button key={ex} onClick={() => ask(ex)} className="text-xs px-3 py-1.5 rounded-full hover:opacity-80" style={{ background: 'color-mix(in srgb, var(--color-text) 7%, transparent)', color: 'var(--color-text-muted)' }}>{ex}</button>
              ))}
            </div>
          </Card>
        )}

        {turns.map((t, i) => (t.role === 'user' ? (
          <div key={i} className="self-end max-w-[80%] px-4 py-2.5 rounded-2xl rounded-br-md text-sm" style={{ background: 'var(--color-primary)', color: '#fff' }}>{t.text}</div>
        ) : (
          <Card key={i} className="p-5 max-w-[95%]">
            {t.result.insufficient && (
              <div className="flex items-center gap-1.5 text-[11px] mb-2" style={{ color: '#9A5A12' }}><Info size={12} /> Not enough in your entries to answer fully</div>
            )}
            <AnswerText text={t.text} sources={t.result.sources} onOpen={openSource} />
            {t.result.sources.length > 0 && (
              <div className="mt-4 grid sm:grid-cols-2 gap-2">
                {t.result.sources.map((s, n) => (
                  <button key={s.ref} onClick={() => openSource(s)} className="text-left rounded-2xl p-3 transition-colors hover:bg-black/[0.03]" style={{ border: '1px solid var(--color-surface-border, rgba(0,0,0,0.08))' }}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="w-4 h-4 rounded-full text-[10px] font-semibold flex items-center justify-center" style={{ background: 'var(--color-primary)', color: '#fff' }}>{n + 1}</span>
                      <span className="text-xs font-medium" style={{ color: 'var(--color-text)' }}>{shortDate(s.date)}</span>
                      <SourceChip type={s.sourceType} />
                    </div>
                    <div className="text-xs line-clamp-3" style={{ color: 'var(--color-text-muted)' }}>{s.excerpt}</div>
                  </button>
                ))}
              </div>
            )}
            {t.result.retrieved?.length > 0 && (
              <details className="mt-3">
                <summary className="text-[11px] cursor-pointer" style={{ color: 'var(--color-text-faint)' }}>{t.result.sources.length ? 'Also looked at' : 'Entries I found'} ({t.result.retrieved.length})</summary>
                <div className="mt-2 flex flex-col gap-1">
                  {t.result.retrieved.map((s) => (
                    <button key={s.ref} onClick={() => openSource(s)} className="text-left text-xs px-2 py-1 rounded-lg hover:bg-black/[0.03]" style={{ color: 'var(--color-text-muted)' }}>
                      {shortDate(s.date)} · {s.title || s.excerpt}
                    </button>
                  ))}
                </div>
              </details>
            )}
            <Steps steps={t.result.steps} />
          </Card>
        )))}

        {busy && (
          <Card className="p-5 flex items-center gap-3 max-w-sm">
            <Loader2 size={16} className="animate-spin" style={{ color: 'var(--color-primary)' }} />
            <span className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Looking through your memories…</span>
          </Card>
        )}
        {error && <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>}
        <div ref={endRef} />

        <form onSubmit={(e) => { e.preventDefault(); ask() }} className="sticky bottom-3 flex items-center gap-2 p-1.5 pl-4 rounded-2xl"
          style={{ background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.1))', boxShadow: '0 10px 30px rgba(0,0,0,0.08)' }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={500} placeholder="Ask about your past…" aria-label="Ask about your past" className="flex-1 bg-transparent outline-none text-sm py-2.5" style={{ color: 'var(--color-text)' }} />
          <button type="submit" disabled={busy || !q.trim()} className="p-2.5 rounded-xl disabled:opacity-40" style={{ background: 'var(--color-primary)', color: '#fff' }} aria-label="Ask"><Send size={15} /></button>
        </form>
      </div>

      <aside className="hidden lg:flex flex-col gap-3">
        <Card className="p-4">
          <div className="text-xs font-semibold mb-2" style={{ color: 'var(--color-text)' }}>How answers work</div>
          <ul className="text-xs space-y-1.5" style={{ color: 'var(--color-text-muted)' }}>
            <li>• An AI agent searches your entries step by step.</li>
            <li>• Every sentence is linked to the entries it came from.</li>
            <li>• If your entries don't say, it tells you — it never fills gaps.</li>
            <li>• Nothing here is a diagnosis.</li>
          </ul>
        </Card>
        {turns.length > 0 && (
          <Card className="p-4">
            <div className="text-xs font-semibold mb-2" style={{ color: 'var(--color-text)' }}>Try next</div>
            <div className="flex flex-col gap-1.5">
              {EXAMPLES.slice(0, 4).map((ex) => <button key={ex} onClick={() => ask(ex)} className="text-left text-xs hover:underline" style={{ color: 'var(--color-text-muted)' }}>{ex}</button>)}
            </div>
          </Card>
        )}
        <Chip>Answers use Google Gemini</Chip>
      </aside>
    </div>
  )
}
