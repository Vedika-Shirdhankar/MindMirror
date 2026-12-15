// src/futureyou/ParkedThoughts.jsx — list of parked thoughts + edit / reschedule / let go
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Bookmark } from 'lucide-react'
import { futureYouApi } from '../lib/api.js'
import { Button, Card, Chip, Modal } from '../dayframe/components/ui.jsx'
import { Empty, ErrorBox, Loading, SupportPanel, describeReturn, muted, faint, useReturnPicker } from './shared.jsx'
import ParkSheet from './ParkSheet.jsx'

const TABS = [
  { key: 'back', label: 'Back now' },
  { key: 'waiting', label: 'Waiting' },
  { key: 'released', label: 'Let go' },
]

function EditThought({ thought, onClose, onSaved }) {
  const [text, setText] = useState(thought.text)
  const picker = useReturnPicker(thought.status === 'returned' ? undefined : thought)
  const [reschedule, setReschedule] = useState(thought.status === 'returned')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [support, setSupport] = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const run = async (fn) => {
    setBusy(true); setError('')
    try { await fn() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const save = (acknowledgedSupport = false) => run(async () => {
    const body = { acknowledgedSupport }
    if (text !== thought.text) body.text = text
    if (reschedule) Object.assign(body, picker.fields())
    if (body.text === undefined && !reschedule) { onClose(); return }
    const r = await futureYouApi.updateThought(thought.id, body)
    if (r.needsSupport) { setSupport(r.support); return }
    onSaved()
  })

  if (support) return <SupportPanel support={support} onClose={onClose} onContinue={() => save(true)} />

  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-sm" style={muted}>Your thought
        <textarea className="fy-area" rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      {reschedule ? (
        <div className="flex flex-col gap-2"><div className="text-sm" style={muted}>Bring it back</div>{picker.ui}</div>
      ) : (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span style={muted}>{describeReturn(thought)}</span>
          <Button size="sm" variant="soft" onClick={() => setReschedule(true)}>Reschedule</Button>
        </div>
      )}
      <p className="text-xs" style={faint}>Times inside your quiet hours move to the morning.</p>
      {error && <ErrorBox message={error} />}
      <div className="flex justify-end"><Button disabled={busy || !text.trim() || (reschedule && !picker.valid)} onClick={() => save(false)}>Save</Button></div>
      <div className="flex flex-wrap justify-between gap-2 pt-2 border-t" style={{ borderColor: 'color-mix(in srgb, var(--color-text) 10%, transparent)' }}>
        <Button variant="ghost" disabled={busy} onClick={() => run(async () => { await futureYouApi.releaseThought(thought.id); onSaved() })}>
          Let it go <span className="text-xs" style={faint}>(kept in “Let go”)</span>
        </Button>
        {confirmDelete ? (
          <span className="flex items-center gap-2 text-sm">Delete for good?
            <Button size="sm" variant="danger" disabled={busy} onClick={() => run(async () => { await futureYouApi.deleteThought(thought.id); onSaved() })}>Delete</Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>Keep</Button>
          </span>
        ) : (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>Delete permanently</Button>
        )}
      </div>
    </div>
  )
}

export default function ParkedThoughts() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [tab, setTab] = useState('waiting')
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState(null)
  const [parkOpen, setParkOpen] = useState(false)

  const load = useCallback((t = tab, p = 1) => {
    setError('')
    futureYouApi.parked({ status: t, page: p, limit: 20 })
      .then((r) => setData((prev) => (p > 1 && prev ? { ...r, items: [...prev.items, ...r.items] } : r)))
      .catch((e) => setError(e.message))
  }, [tab])

  // First load: open on "Back now" if anything has returned.
  useEffect(() => {
    futureYouApi.parked({ status: 'back', limit: 20 })
      .then((r) => { if (r.counts.back > 0) { setTab('back'); setData(r) } else load('waiting') })
      .catch((e) => setError(e.message))
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Deep link from the bell / check-in: open that thought.
  useEffect(() => {
    if (!id) return
    futureYouApi.thought(id).then((r) => setEditing(r.thought)).catch((e) => setError(e.message))
  }, [id])

  const switchTab = (t) => { setTab(t); setPage(1); setData(null); load(t, 1) }
  const refresh = () => { setEditing(null); if (id) navigate('/future-you/parked'); setData(null); load(tab, 1) }

  return (
    <div className="flex flex-col gap-5 max-w-2xl">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl">Your parked thoughts</h1>
          <p className="text-sm mt-1" style={muted}>Waiting safely until you're ready. Nothing here needs doing right now.</p>
        </div>
        <Button variant="soft" onClick={() => setParkOpen(true)}>Park a thought</Button>
      </div>

      <div role="tablist" aria-label="Parked thoughts" className="flex gap-2">
        {TABS.map((t) => (
          <button key={t.key} role="tab" id={`tab-${t.key}`} aria-selected={tab === t.key} aria-controls="parked-panel" onClick={() => switchTab(t.key)}
            className="min-h-[40px] px-4 rounded-full text-sm"
            style={tab === t.key ? { background: 'var(--color-primary)', color: '#fff', fontWeight: 600 } : { background: 'color-mix(in srgb, var(--color-text) 6%, transparent)' }}>
            {t.label}{data?.counts ? ` · ${data.counts[t.key]}` : ''}
          </button>
        ))}
      </div>

      <div role="tabpanel" id="parked-panel" aria-labelledby={`tab-${tab}`} className="flex flex-col gap-3">
        {error && <ErrorBox message={error} onRetry={() => load(tab, 1)} />}
        {!data && !error && <Loading />}
        {data && data.items.length === 0 && (
          <Empty icon={Bookmark}
            title={tab === 'back' ? 'Nothing has come back yet' : tab === 'released' ? 'Nothing let go yet' : 'Nothing parked'}
            body={tab === 'waiting' ? 'When a thought keeps pulling you back, park it here. It will wait for you.' : 'Thoughts show up here when they come back or when you let them go.'}
            action={tab === 'waiting' && <Button variant="soft" onClick={() => setParkOpen(true)}>Park a thought</Button>} />
        )}
        {data?.items.map((t) => (
          <Card key={t.id} className="p-4 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Chip tone={t.status === 'returned' ? 'ok' : t.status === 'released' ? 'neutral' : 'primary'}>
                {t.status === 'returned' ? 'Ready to look at' : t.status === 'released' ? 'Let go' : 'Parked'}
              </Chip>
              <span className="text-xs" style={faint}>{describeReturn(t)}</span>
            </div>
            <p className="font-serif text-[15px] leading-relaxed">{t.text}</p>
            {t.status !== 'released' && (
              <div className="flex flex-wrap gap-1 -ml-2">
                <button type="button" className="min-h-[44px] px-2 text-sm" style={{ color: 'var(--color-primary)' }} onClick={() => setEditing(t)}>Edit or reschedule</button>
                <button type="button" className="min-h-[44px] px-2 text-sm" style={{ color: '#2F6F68' }}
                  onClick={async () => { try { await futureYouApi.releaseThought(t.id); refresh() } catch (e) { setError(e.message) } }}>Let it go</button>
              </div>
            )}
          </Card>
        ))}
        {data?.hasMore && <Button variant="ghost" onClick={() => { const p = page + 1; setPage(p); load(tab, p) }}>Show more</Button>}
      </div>

      <Modal open={Boolean(editing)} onClose={() => { setEditing(null); if (id) navigate('/future-you/parked') }} title={editing?.status === 'returned' ? 'Your thought is back' : 'Edit or reschedule'}>
        {editing && <EditThought thought={editing} onClose={() => setEditing(null)} onSaved={refresh} />}
      </Modal>
      <ParkSheet open={parkOpen} onClose={() => setParkOpen(false)} onParked={() => { setParkOpen(false); switchTab('waiting') }} />
    </div>
  )
}
