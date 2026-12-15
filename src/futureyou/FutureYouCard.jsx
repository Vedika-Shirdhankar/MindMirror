// src/futureyou/FutureYouCard.jsx — the card the user opens when they feel stuck in the past
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CloudRain, Sun, EyeOff, ArrowRight, Shuffle, ShieldCheck } from 'lucide-react'
import { futureYouApi } from '../lib/api.js'
import { Button, Card, Chip, Modal } from '../dayframe/components/ui.jsx'
import { useOpenMemory, SourceChip, shortDate } from '../memory/MemoryShared.jsx'
import { ErrorBox, Loading, muted, faint } from './shared.jsx'
import ParkSheet from './ParkSheet.jsx'

function Option({ icon: Icon, title, body, selected, onClick }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className="text-left flex gap-3 rounded-2xl p-4 w-full transition-colors"
      style={selected
        ? { background: 'color-mix(in srgb, var(--color-primary) 10%, transparent)', border: '1px solid var(--color-primary)' }
        : { background: 'color-mix(in srgb, var(--color-text) 4%, transparent)', border: '1px solid color-mix(in srgb, var(--color-text) 10%, transparent)' }}
    >
      <Icon size={20} className="shrink-0 mt-0.5" style={{ color: selected ? 'var(--color-primary)' : 'var(--color-text-faint)' }} />
      <span>
        <span className="block font-medium text-[15px]">{title}</span>
        <span className="block text-sm mt-0.5 leading-snug" style={muted}>{body}</span>
      </span>
    </button>
  )
}

function ProofBox({ proof, onChange }) {
  const openMemory = useOpenMemory()
  const [busy, setBusy] = useState(false)
  const [detail, setDetail] = useState(false)
  const [err, setErr] = useState('')
  const act = async (fn) => {
    setBusy(true); setErr('')
    try { onChange(await fn()) } catch (e) { setErr(e.message) } finally { setBusy(false) }
  }

  if (proof.status === 'session_win') {
    const s = proof.session
    return (
      <Card className="p-5" style={{ background: 'color-mix(in srgb, #2F6F68 7%, var(--color-surface))' }}>
        <div className="text-[11px] uppercase tracking-[0.14em] mb-2" style={{ color: '#2F6F68' }}>You've done this before</div>
        <p className="text-sm">On {shortDate(s.date)} you studied {s.minutes} minutes{s.goalLabel ? ` for ${s.goalLabel}` : ''} and marked it a win.</p>
        {s.note && <p className="font-serif mt-2">“{s.note}”</p>}
      </Card>
    )
  }
  if (proof.status !== 'pair') return null

  const { before, after } = proof
  return (
    <Card className="p-5 flex flex-col gap-3" style={{ background: 'color-mix(in srgb, #2F6F68 7%, var(--color-surface))' }}>
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] uppercase tracking-[0.14em]" style={{ color: '#2F6F68' }}>You've done this before</div>
        {proof.total > 1 && <span className="text-xs" style={faint}>{proof.index + 1} of {proof.total}</span>}
      </div>
      {!proof.approved ? (
        <>
          <p className="text-sm leading-relaxed">
            Two of your own entries, {proof.daysApart} days apart — one from {shortDate(before.date)} and one from {shortDate(after.date)} — might help right now. Show them?
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => act(() => futureYouApi.approveProof(before.memoryId, after.memoryId, proof.index))}>Show them</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(async () => { await futureYouApi.hideProof(before.memoryId); await futureYouApi.hideProof(after.memoryId); return futureYouApi.proof(0) })}>Don't use these</Button>
          </div>
        </>
      ) : (
        <>
          {[before, after].map((m) => (
            <div key={m.memoryId} className="flex gap-3">
              <span className="text-xs w-14 shrink-0 pt-0.5" style={faint}>{shortDate(m.date).replace(/,? \d{4}$/, '')}</span>
              <span className="font-serif text-[15px] leading-snug">“{m.excerpt}”</span>
            </div>
          ))}
          <button type="button" className="self-start text-sm min-h-[44px]" style={{ color: '#2F6F68' }} onClick={() => setDetail(true)}>See both entries and why they were chosen</button>
        </>
      )}
      {err && <ErrorBox message={err} />}

      <Modal open={detail} onClose={() => setDetail(false)} title="You've done this before" wide>
        <div className="flex flex-col gap-4">
          {[before, after].map((m, i) => (
            <Card key={m.memoryId} className="p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{shortDate(m.date)}</span>
                <SourceChip type={m.sourceType} />
              </div>
              <p className="font-serif text-[15px] leading-relaxed">“{m.excerpt}”</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="soft" onClick={() => openMemory(m.sourceType, m.sourceId)}>Open the full entry</Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => act(async () => { await futureYouApi.hideProof(m.memoryId); setDetail(false); return futureYouApi.proof(0) })}>
                  <EyeOff size={14} /> Never use this entry
                </Button>
              </div>
              {i === 0 && <div className="text-xs pl-1" style={faint}>↓ {proof.daysApart} days later</div>}
            </Card>
          ))}
          <div className="rounded-2xl p-4 text-sm flex gap-3" style={{ background: 'color-mix(in srgb, #2F6F68 8%, transparent)' }}>
            <ShieldCheck size={18} className="shrink-0" style={{ color: '#2F6F68' }} />
            <span><b className="font-medium">Why these were chosen.</b> {proof.reason}</span>
          </div>
          {proof.total > 1 && (
            <Button variant="ghost" disabled={busy} onClick={() => act(() => futureYouApi.proof(proof.index + 1))}><Shuffle size={14} /> Show a different example</Button>
          )}
        </div>
      </Modal>
    </Card>
  )
}

export default function FutureYouCard() {
  const navigate = useNavigate()
  const [card, setCard] = useState(null)
  const [error, setError] = useState('')
  const [choice, setChoice] = useState('park')
  const [parkOpen, setParkOpen] = useState(false)
  const [reply, setReply] = useState('')

  const load = useCallback(() => {
    setError('')
    futureYouApi.card().then(setCard).catch((e) => setError(e.message))
  }, [])
  useEffect(() => { load() }, [load])

  if (error) return <ErrorBox message={`Couldn't load your card. ${error}`} onRetry={load} />
  if (!card) return <Loading label="Looking through your entries…" />

  const { copy } = card
  const say = async (c) => { try { const r = await futureYouApi.choice(c); setReply(r.reply) } catch { /* the choice is only a counter */ } }

  return (
    <div className="flex flex-col gap-5 max-w-xl">
      <div className="flex items-center gap-2">
        {card.tone !== 'gentle' && <Chip tone="warn">{card.tone === 'blunt' ? 'Blunt' : 'Direct'} tone · you chose this</Chip>}
        {card.returnedThoughts > 0 && <Chip tone="primary">{card.returnedThoughts} parked thought{card.returnedThoughts > 1 ? 's' : ''} back</Chip>}
      </div>
      <div>
        <h1 className="font-serif text-3xl leading-tight">{copy.headline}</h1>
        <p className="mt-2 text-sm" style={muted}>{copy.sub}</p>
        {!card.goal.label && (
          <button type="button" onClick={() => navigate('/future-you/settings')} className="mt-1 text-sm min-h-[44px]" style={{ color: 'var(--color-primary)' }}>
            Add what you're working towards →
          </button>
        )}
      </div>

      <div role="radiogroup" aria-label="Two ways today can go" className="flex flex-col gap-2">
        <Option icon={CloudRain} title={copy.stayTitle} body={copy.stayBody} selected={choice === 'stay'} onClick={() => { setChoice('stay'); say('stay') }} />
        <Option icon={Sun} title={copy.parkTitle} body={copy.parkBody} selected={choice === 'park'} onClick={() => { setChoice('park'); say('park') }} />
      </div>

      <ProofBox proof={card.proof} onChange={(p) => setCard((c) => ({ ...c, proof: p }))} />
      {card.proof.status === 'none' && card.futureSelf == null && (
        <p className="text-sm" style={faint}>There isn't a past example that fits yet — so we won't make one up. Wins you mark after a session will show up here.</p>
      )}

      {card.futureSelf && (
        <Card className="p-5">
          <div className="text-[11px] uppercase tracking-[0.14em] mb-1" style={faint}>Your Future Self said</div>
          {card.futureSelf.text
            ? <p className="font-serif text-lg">“{card.futureSelf.text}”</p>
            : <p className="text-sm">You recorded a {card.futureSelf.type} message for moments like this. <a href={card.futureSelf.manageUrl} style={{ color: 'var(--color-primary)' }}>Play it</a></p>}
        </Card>
      )}

      {choice === 'stay' ? (
        <div className="flex flex-col gap-2">
          <p className="text-sm" style={muted}>Okay. If you want to write it out instead of replaying it, your journal is here.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="soft" onClick={() => navigate('/write/journal')}>Write it in my journal</Button>
            <Button variant="ghost" onClick={() => setChoice('park')}>Actually, park it</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Button size="lg" onClick={() => { say('start'); navigate('/future-you/session') }}>{copy.start} <ArrowRight size={16} /></Button>
          <Button size="lg" variant="soft" onClick={() => setParkOpen(true)}>Park the thought first</Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 text-sm" style={muted}>
        <button type="button" className="min-h-[44px] px-2" onClick={() => say('not_now')}>Not now</button>
        <button type="button" className="min-h-[44px] px-2" onClick={() => { say('not_happening'); navigate('/') }}>This isn't what's happening</button>
        {card.tone === 'blunt' && <button type="button" className="min-h-[44px] px-2" onClick={() => navigate('/future-you/settings')}>Too harsh today</button>}
      </div>
      {reply && <p className="text-sm font-serif" role="status">{reply}</p>}

      <ParkSheet
        open={parkOpen}
        origin="future_you"
        defaultSession
        onClose={() => setParkOpen(false)}
        onParked={() => { setParkOpen(false); navigate('/future-you/session') }}
      />
    </div>
  )
}
