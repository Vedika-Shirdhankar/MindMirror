// src/memory/LifeChapters.jsx — organise memories into chapters (manual + editable AI suggestions)
import { useCallback, useEffect, useState } from 'react'
import { Plus, Loader2, Sparkles, Pencil, Trash2, X, ArrowLeft, BookMarked, Check } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import { Button, Card, Chip, EmptyState, Modal, SourceChip, shortDate, useOpenMemory } from './MemoryShared.jsx'

const COLORS = ['#7F77DD', '#2F6F68', '#D9822B', '#C4616B', '#4D7D99', '#6F8C65', '#8A76C9']

function ChapterForm({ initial, onSave, onCancel, saving }) {
  const [title, setTitle] = useState(initial?.title || '')
  const [description, setDescription] = useState(initial?.description || '')
  const [color, setColor] = useState(initial?.color || COLORS[0])
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (title.trim()) onSave({ title: title.trim(), description: description.trim(), color }) }} className="flex flex-col gap-3">
      <label className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Title
        <input autoFocus value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. College Journey" className="mt-1 w-full px-3 py-2 rounded-xl text-sm" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.1))', color: 'var(--color-text)' }} />
      </label>
      <label className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Description (optional)
        <textarea value={description} maxLength={500} rows={2} onChange={(e) => setDescription(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-xl text-sm resize-none" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.1))', color: 'var(--color-text)' }} />
      </label>
      <div className="flex items-center gap-2" role="radiogroup" aria-label="Chapter colour">
        {COLORS.map((c) => <button type="button" key={c} onClick={() => setColor(c)} aria-checked={color === c} role="radio" className="w-6 h-6 rounded-full" style={{ background: c, outline: color === c ? '2px solid var(--color-text)' : 'none', outlineOffset: 2 }} />)}
      </div>
      <div className="flex justify-end gap-2 mt-1">
        <Button type="button" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={saving || !title.trim()}>{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </form>
  )
}

function MemoryPicker({ open, onClose, onPick, exclude }) {
  const [items, setItems] = useState([]); const [page, setPage] = useState(1); const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(false); const [picked, setPicked] = useState([])
  const load = useCallback(async (p) => {
    setLoading(true)
    try { const r = await memoryApi.items({ page: p, limit: 20 }); setItems((x) => (p === 1 ? r.items : [...x, ...r.items])); setMore(r.hasMore); setPage(p) } finally { setLoading(false) }
  }, [])
  useEffect(() => { if (open) { setPicked([]); load(1) } }, [open, load])
  const key = (m) => `${m.sourceType}:${m.sourceId}`
  return (
    <Modal open={open} onClose={onClose} title="Add memories" wide>
      <div className="flex flex-col gap-1.5 max-h-[55vh] overflow-y-auto">
        {items.filter((m) => !exclude.has(key(m))).map((m) => {
          const on = picked.some((p) => key(p) === key(m))
          return (
            <button key={m.id} onClick={() => setPicked((p) => (on ? p.filter((x) => key(x) !== key(m)) : [...p, m]))} className="text-left flex items-start gap-3 p-2.5 rounded-xl hover:bg-black/[0.03]">
              <span className="w-5 h-5 mt-0.5 rounded-md flex items-center justify-center flex-shrink-0" style={{ border: '1.5px solid var(--color-primary)', background: on ? 'var(--color-primary)' : 'transparent' }}>{on && <Check size={12} color="#fff" />}</span>
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-xs mb-0.5"><span style={{ color: 'var(--color-text)' }}>{shortDate(m.date)}</span><SourceChip type={m.sourceType} /></span>
                <span className="text-xs line-clamp-2" style={{ color: 'var(--color-text-muted)' }}>{m.excerpt}</span>
              </span>
            </button>
          )
        })}
        {loading && <Loader2 className="animate-spin mx-auto my-3" size={16} />}
        {more && !loading && <Button variant="ghost" size="sm" onClick={() => load(page + 1)}>Load more</Button>}
      </div>
      <div className="flex justify-end gap-2 mt-4">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button disabled={!picked.length} onClick={() => onPick(picked)}>Add {picked.length || ''}</Button>
      </div>
    </Modal>
  )
}

function ChapterView({ id, onBack, onChanged }) {
  const openMemory = useOpenMemory()
  const [data, setData] = useState(null); const [editing, setEditing] = useState(false); const [picking, setPicking] = useState(false)
  const [busy, setBusy] = useState(false); const [error, setError] = useState('')
  const load = useCallback(() => memoryApi.chapter(id).then(setData).catch((e) => setError(e.message)), [id])
  useEffect(() => { load() }, [load])
  if (!data) return error ? <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p> : <div className="py-12 flex justify-center"><Loader2 className="animate-spin" size={18} /></div>
  const c = data.chapter
  const mutate = async (fn) => { setBusy(true); try { await fn(); await load(); onChanged() } catch (e) { setError(e.message) } finally { setBusy(false) } }

  return (
    <div className="flex flex-col gap-5">
      <button onClick={onBack} className="flex items-center gap-1.5 text-sm self-start" style={{ color: 'var(--color-text-muted)' }}><ArrowLeft size={15} /> All chapters</button>
      <Card className="p-6" style={{ borderTop: `4px solid ${c.color}` }}>
        {editing ? (
          <ChapterForm initial={c} saving={busy} onCancel={() => setEditing(false)} onSave={(v) => mutate(async () => { await memoryApi.updateChapter(id, v); setEditing(false) })} />
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-serif text-3xl" style={{ color: 'var(--color-text)' }}>{c.title}</h2>
              {c.description && <p className="text-sm mt-1 max-w-xl" style={{ color: 'var(--color-text-muted)' }}>{c.description}</p>}
              <div className="text-xs mt-2" style={{ color: 'var(--color-text-faint)' }}>{data.total} memories{c.origin === 'suggested' ? ' · started from a suggestion' : ''}</div>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}><Pencil size={13} /> Rename</Button>
              <Button size="sm" variant="soft" onClick={() => setPicking(true)}><Plus size={13} /> Add memories</Button>
              <Button size="sm" variant="danger" onClick={() => window.confirm('Delete this chapter? Your memories stay untouched.') && mutate(async () => { await memoryApi.deleteChapter(id); onBack() })}><Trash2 size={13} /></Button>
            </div>
          </div>
        )}
      </Card>
      {error && <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>}
      {data.memories.length === 0 ? (
        <EmptyState icon={BookMarked} title="This chapter is empty" body="Add memories that belong to this part of your life." action={<Button onClick={() => setPicking(true)}><Plus size={14} /> Add memories</Button>} />
      ) : (
        <ol className="relative pl-6 flex flex-col gap-3" style={{ borderLeft: `2px solid ${c.color}40` }}>
          {data.memories.map((m) => (
            <li key={m.id} className="relative">
              <span className="absolute -left-[31px] top-4 w-3 h-3 rounded-full" style={{ background: c.color, boxShadow: '0 0 0 4px var(--color-bg)' }} />
              <Card className="p-4 flex items-start justify-between gap-3">
                <button onClick={() => openMemory(m.sourceType, m.sourceId)} className="text-left min-w-0 flex-1">
                  <div className="flex items-center gap-2 mb-1"><span className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>{shortDate(m.date)}</span><SourceChip type={m.sourceType} /></div>
                  <div className="text-sm line-clamp-3" style={{ color: 'var(--color-text-muted)' }}>{m.excerpt}</div>
                </button>
                <button onClick={() => mutate(() => memoryApi.chapterMemories(id, { remove: [{ sourceType: m.sourceType, sourceId: m.sourceId }] }))} className="p-1.5 rounded-full hover:bg-black/5" aria-label="Remove from chapter" title="Remove from chapter"><X size={14} /></button>
              </Card>
            </li>
          ))}
        </ol>
      )}
      {data.missing > 0 && <p className="text-xs" style={{ color: 'var(--color-text-faint)' }}>{data.missing} memor{data.missing === 1 ? 'y was' : 'ies were'} deleted since being added.</p>}
      <MemoryPicker open={picking} onClose={() => setPicking(false)} exclude={new Set(data.memories.map((m) => `${m.sourceType}:${m.sourceId}`))}
        onPick={(ms) => { setPicking(false); mutate(() => memoryApi.chapterMemories(id, { add: ms.map((m) => ({ sourceType: m.sourceType, sourceId: m.sourceId })) })) }} />
    </div>
  )
}

export default function LifeChapters() {
  const [chapters, setChapters] = useState(null)
  const [suggestions, setSuggestions] = useState(null)
  const [loadingSug, setLoadingSug] = useState(false)
  const [creating, setCreating] = useState(null) // null | {} | suggestion
  const [openId, setOpenId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(() => memoryApi.chapters().then((r) => setChapters(r.chapters)).catch((e) => setError(e.message)), [])
  useEffect(() => { load() }, [load])
  const suggest = async () => { setLoadingSug(true); try { setSuggestions((await memoryApi.chapterSuggestions()).suggestions) } catch (e) { setError(e.message) } finally { setLoadingSug(false) } }

  const save = async (values) => {
    setBusy(true)
    try {
      const s = creating?.memories ? creating : null
      const { chapter } = await memoryApi.createChapter({ ...values, origin: s ? 'suggested' : 'manual', memories: s ? s.memories.map((m) => ({ sourceType: m.sourceType, sourceId: m.sourceId })) : [] })
      if (s) setSuggestions((list) => list.filter((x) => x.key !== s.key))
      setCreating(null); await load(); setOpenId(chapter._id)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  if (openId) return <ChapterView id={openId} onBack={() => { setOpenId(null); load() }} onChanged={load} />

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <p className="text-sm max-w-lg" style={{ color: 'var(--color-text-muted)' }}>Group memories into the chapters of your story. Suggestions come from topics you return to — you decide what to keep, rename or delete.</p>
        <div className="flex gap-2">
          <Button variant="soft" onClick={suggest} disabled={loadingSug}>{loadingSug ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} Suggest chapters</Button>
          <Button onClick={() => setCreating({})}><Plus size={14} /> New chapter</Button>
        </div>
      </div>
      {error && <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>}

      {suggestions && (
        <div className="flex flex-col gap-3">
          <div className="text-[11px] uppercase tracking-[0.14em]" style={{ color: 'var(--color-text-faint)' }}>Suggestions</div>
          {suggestions.length === 0 ? <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>No new chapter ideas right now — suggestions need a topic you've written about across several weeks.</p> : (
            <div className="grid md:grid-cols-2 gap-3">
              {suggestions.map((s) => (
                <Card key={s.key} className="p-5" style={{ borderStyle: 'dashed' }}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>{s.title}</div>
                    {s.aiNamed && <Chip><Sparkles size={10} /> AI name</Chip>}
                  </div>
                  <p className="text-xs mt-1" style={{ color: 'var(--color-text-muted)' }}>{s.reason} {shortDate(s.from)} → {shortDate(s.to)}</p>
                  <div className="flex gap-2 mt-3">
                    <Button size="sm" onClick={() => setCreating(s)}>Review & create</Button>
                    <Button size="sm" variant="ghost" onClick={() => setSuggestions((l) => l.filter((x) => x.key !== s.key))}>Dismiss</Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {!chapters ? <div className="py-12 flex justify-center"><Loader2 className="animate-spin" size={18} /></div> : chapters.length === 0 ? (
        <EmptyState icon={BookMarked} title="No chapters yet" body="Start one yourself — College Journey, Learning and Growth, New Beginnings — or let MindMirror suggest some from your entries." />
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {chapters.map((c) => (
            <button key={c._id} onClick={() => setOpenId(c._id)} className="text-left group">
              <Card className="p-5 h-full transition-all group-hover:-translate-y-0.5 group-hover:shadow-xl" style={{ borderTop: `4px solid ${c.color}` }}>
                <div className="font-serif text-xl" style={{ color: 'var(--color-text)' }}>{c.title}</div>
                {c.description && <p className="text-xs mt-1 line-clamp-2" style={{ color: 'var(--color-text-muted)' }}>{c.description}</p>}
                <div className="text-xs mt-3" style={{ color: 'var(--color-text-faint)' }}>{c.memoryCount} memor{c.memoryCount === 1 ? 'y' : 'ies'}</div>
              </Card>
            </button>
          ))}
        </div>
      )}

      <Modal open={Boolean(creating)} onClose={() => setCreating(null)} title={creating?.memories ? 'Create chapter from suggestion' : 'New chapter'}>
        {creating?.memories && (
          <div className="mb-4 max-h-40 overflow-y-auto flex flex-col gap-1">
            {creating.memories.map((m) => <div key={m.id} className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{shortDate(m.date)} · {m.title}</div>)}
          </div>
        )}
        {creating && <ChapterForm initial={creating.memories ? { title: creating.title, description: creating.description } : null} saving={busy} onCancel={() => setCreating(null)} onSave={save} />}
      </Modal>
    </div>
  )
}
