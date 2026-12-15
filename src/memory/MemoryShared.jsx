// src/memory/MemoryShared.jsx — memory viewer, connections panel and small shared pieces
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, PenLine, Video, NotebookPen, Sparkles, Link2, ArrowUpRight, Loader2, Target, Trophy, Repeat } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import { Button, Card, Chip, Modal, formatJournalDate } from '../dayframe/components/ui.jsx'

export const SOURCE_META = {
  journal: { label: 'Journal', icon: BookOpen, color: '#7F77DD' },
  dayframe: { label: 'DayFrame', icon: NotebookPen, color: '#2F6F68' },
  video: { label: 'Video', icon: Video, color: '#D9822B' },
  studio: { label: 'Studio', icon: PenLine, color: '#C4616B' },
}

export function SourceChip({ type }) {
  const m = SOURCE_META[type] || SOURCE_META.journal
  const Icon = m.icon
  return (
    <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full" style={{ background: `${m.color}1A`, color: m.color }}>
      <Icon size={11} /> {m.label}
    </span>
  )
}

export function shortDate(iso) { return formatJournalDate(iso, { day: 'numeric', month: 'short', year: 'numeric' }) }

/** Opening any memory anywhere goes through this context → one viewer modal. */
const ViewerCtx = createContext(() => {})
export const useOpenMemory = () => useContext(ViewerCtx)

export function MemoryViewerProvider({ children }) {
  const [target, setTarget] = useState(null)
  const open = useCallback((sourceType, sourceId) => setTarget({ sourceType, sourceId }), [])
  return (
    <ViewerCtx.Provider value={open}>
      {children}
      <MemoryViewer target={target} onClose={() => setTarget(null)} onNavigate={(t) => setTarget(t)} />
    </ViewerCtx.Provider>
  )
}

function MemoryViewer({ target, onClose, onNavigate }) {
  const [memory, setMemory] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!target) return
    setMemory(null); setError('')
    memoryApi.item(target.sourceType, target.sourceId).then((r) => setMemory(r.memory)).catch((e) => setError(e.message))
  }, [target])
  if (!target) return null
  return (
    <Modal open onClose={onClose} title={memory ? formatJournalDate(memory.date) : 'Memory'} wide>
      {error && <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>}
      {!memory && !error && <div className="py-10 flex justify-center"><Loader2 className="animate-spin" size={18} /></div>}
      {memory && (
        <div className="grid md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-6">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <SourceChip type={memory.sourceType} />
              <Chip>{memory.verification === 'ai-transcribed' ? 'AI transcript' : memory.verification === 'user-verified' ? 'Verified by you' : 'Written by you'}</Chip>
              {memory.categories.slice(0, 4).map((c) => <Chip key={c}>{c}</Chip>)}
            </div>
            <div className="text-[15px] leading-7 whitespace-pre-wrap max-h-[55vh] overflow-y-auto pr-2" style={{ color: 'var(--color-text)', fontFamily: "'Fraunces', Georgia, serif" }}>
              {memory.text || '(This memory has no text.)'}
            </div>
            <Link to={memory.openUrl} onClick={onClose} className="inline-flex items-center gap-1 mt-4 text-sm" style={{ color: 'var(--color-primary)' }}>
              Open in {SOURCE_META[memory.sourceType]?.label} <ArrowUpRight size={14} />
            </Link>
          </div>
          <MemoryConnections sourceType={memory.sourceType} sourceId={memory.sourceId} onOpen={onNavigate} compact />
        </div>
      )}
    </Modal>
  )
}

const KIND_META = {
  'goal-progress': { label: 'Goal → progress', icon: Target },
  'recurring-theme': { label: 'Recurring theme', icon: Repeat },
  continuation: { label: 'Continues', icon: Link2 },
  'same-topic': { label: 'Same topic', icon: Repeat },
  contrast: { label: 'Contrast', icon: Link2 },
  related: { label: 'Related', icon: Link2 },
}

/** "Related memories" for one memory — deterministic first, optional AI check. */
export function MemoryConnections({ sourceType, sourceId, onOpen, compact = false }) {
  const openGlobal = useOpenMemory()
  const open = onOpen ? (t) => onOpen(t) : (t) => openGlobal(t.sourceType, t.sourceId)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    memoryApi.connections(sourceType, sourceId).then((r) => alive && setData(r)).catch((e) => alive && setError(e.message)).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [sourceType, sourceId])

  const aiCheck = async () => {
    setChecking(true)
    try { setData(await memoryApi.connections(sourceType, sourceId, true)) } catch (e) { setError(e.message) } finally { setChecking(false) }
  }

  return (
    <div className={compact ? '' : 'mt-3'}>
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="text-[11px] uppercase tracking-[0.14em] flex items-center gap-1.5" style={{ color: 'var(--color-text-faint)' }}><Link2 size={12} /> Related memories</div>
        {data?.connections?.length > 0 && !data.aiChecked && (
          <button onClick={aiCheck} disabled={checking} className="text-[11px] flex items-center gap-1" style={{ color: 'var(--color-primary)' }}>
            {checking ? <Loader2 size={11} className="animate-spin" /> : <Sparkles size={11} />} Explain with AI
          </button>
        )}
      </div>
      {loading && <div className="text-xs py-3" style={{ color: 'var(--color-text-faint)' }}>Finding connections…</div>}
      {error && <div className="text-xs" style={{ color: '#B4413C' }}>{error}</div>}
      {data && !loading && (
        <>
          {data.connections.length === 0 ? (
            <p className="text-xs py-2" style={{ color: 'var(--color-text-faint)' }}>No closely related memories yet. Connections appear when you write about something more than once.</p>
          ) : (
            <ol className="relative flex flex-col gap-2 pl-4" style={{ borderLeft: '1px dashed color-mix(in srgb, var(--color-primary) 35%, transparent)' }}>
              {data.connections.map((c) => {
                const k = KIND_META[c.kind] || KIND_META.related
                const KIcon = k.icon
                return (
                  <li key={c.memory.id} className="relative">
                    <span className="absolute -left-[21px] top-3 w-2.5 h-2.5 rounded-full" style={{ background: 'var(--color-primary)', boxShadow: '0 0 0 3px var(--color-bg)' }} />
                    <button onClick={() => open({ sourceType: c.memory.sourceType, sourceId: c.memory.sourceId })} className="w-full text-left rounded-2xl p-3 transition-colors hover:bg-black/[0.03]">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] mb-1" style={{ color: 'var(--color-text-faint)' }}>
                        <span>{shortDate(c.memory.date)}</span><span>·</span><span>{c.relation}</span>
                        <span className="inline-flex items-center gap-1 ml-1 px-1.5 rounded-full" style={{ background: 'color-mix(in srgb, var(--color-primary) 10%, transparent)', color: 'var(--color-primary)' }}><KIcon size={10} /> {k.label}</span>
                      </div>
                      <div className="text-sm line-clamp-2" style={{ color: 'var(--color-text)' }}>{c.memory.title || c.memory.excerpt}</div>
                      <div className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>
                        {c.explanation ? <><Sparkles size={10} className="inline mr-1" style={{ color: 'var(--color-primary)' }} />{c.explanation}</> : c.reasons.join(' · ')}
                      </div>
                    </button>
                  </li>
                )
              })}
            </ol>
          )}
          {data.recurringThemes?.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {data.recurringThemes.map((t) => <Chip key={t.topic} tone="primary"><Repeat size={10} /> {t.topic} · {t.days} days</Chip>)}
            </div>
          )}
          {(data.goalSignals?.hasGoals || data.goalSignals?.hasAchievement) && (
            <div className="mt-2 flex gap-1.5">
              {data.goalSignals.hasGoals && <Chip><Target size={10} /> Mentions a goal</Chip>}
              {data.goalSignals.hasAchievement && <Chip tone="ok"><Trophy size={10} /> Mentions an achievement</Chip>}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function EmptyState({ icon: Icon, title, body, action }) {
  return (
    <Card className="p-10 text-center">
      {Icon && <Icon size={26} className="mx-auto mb-3" style={{ color: 'var(--color-primary)' }} />}
      <div className="font-serif text-xl mb-2" style={{ color: 'var(--color-text)' }}>{title}</div>
      <p className="text-sm max-w-md mx-auto" style={{ color: 'var(--color-text-muted)' }}>{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  )
}

export { Button, Card, Chip, Modal }

/** Collapsible "Related memories" for list views (Journal page). */
export function RelatedMemoriesToggle({ sourceType, sourceId }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-3">
      <button onClick={() => setOpen((v) => !v)} className="text-[11px] flex items-center gap-1.5 px-2.5 py-1 rounded-full transition-colors"
        style={{ background: open ? 'color-mix(in srgb, var(--color-primary) 12%, transparent)' : 'color-mix(in srgb, var(--color-text) 5%, transparent)', color: open ? 'var(--color-primary)' : 'var(--color-text-muted)' }}
        aria-expanded={open}>
        <Link2 size={11} /> {open ? 'Hide related memories' : 'Related memories'}
      </button>
      {open && <div className="mt-2 rounded-2xl p-3" style={{ background: 'color-mix(in srgb, var(--color-text) 3%, transparent)' }}><MemoryConnections sourceType={sourceType} sourceId={sourceId} compact /></div>}
    </div>
  )
}
