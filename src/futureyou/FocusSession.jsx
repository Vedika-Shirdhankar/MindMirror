// src/futureyou/FocusSession.jsx — set up → timer → check-in. State lives on the server,
// so a refresh or a second tab picks up the same running session.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Timer, Pause, Trophy } from 'lucide-react'
import { futureYouApi } from '../lib/api.js'
import { Button, Card, Chip } from '../dayframe/components/ui.jsx'
import { ErrorBox, Loading, PillGroup, muted, faint } from './shared.jsx'
import ParkSheet from './ParkSheet.jsx'

function Setup({ goal, onStarted }) {
  const [label, setLabel] = useState(goal || '')
  const [minutes, setMinutes] = useState(25)
  const [parkOpen, setParkOpen] = useState(false)
  const [parkedNote, setParkedNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const start = async () => {
    setBusy(true); setError('')
    try { const r = await futureYouApi.startSession({ goalLabel: label.trim(), minutes }); onStarted(r.session) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="flex flex-col gap-5 max-w-xl">
      <div>
        <h1 className="font-serif text-3xl">Set up your session</h1>
        <p className="text-sm mt-1" style={muted}>One small step. You can stop whenever you like.</p>
      </div>
      <label className="flex flex-col gap-2 text-sm" style={muted}>What are you working on? (optional)
        <input className="fy-input" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. OS revision — Module 4" />
      </label>
      <div className="flex flex-col gap-2">
        <div className="text-sm" style={muted}>How long?</div>
        <PillGroup label="Session length" value={minutes} onChange={setMinutes} options={[10, 25, 45].map((m) => ({ value: m, label: `${m} min` }))} />
      </div>
      {parkedNote && <p className="text-sm" role="status" style={{ color: '#2F6F68' }}>{parkedNote}</p>}
      {error && <ErrorBox message={error} />}
      <div className="flex flex-col gap-2">
        <Button size="lg" disabled={busy} onClick={start}><Timer size={16} /> {busy ? 'Starting…' : `Start ${minutes} minutes`}</Button>
        {!parkedNote && <Button size="lg" variant="soft" onClick={() => setParkOpen(true)}>Park a thought first</Button>}
      </div>
      <ParkSheet open={parkOpen} defaultSession origin="session_setup" onClose={() => setParkOpen(false)}
        onParked={(t) => { setParkOpen(false); setParkedNote(t.returnMode === 'after_session' ? 'Parked. It comes back when this session ends.' : 'Parked. It will come back when you chose.') }} />
    </div>
  )
}

function Running({ session, onEnded }) {
  const [now, setNow] = useState(Date.now())
  const [error, setError] = useState('')
  const ending = useRef(false)
  const end = useCallback(async (reason) => {
    if (ending.current) return
    ending.current = true
    try { onEnded((await futureYouApi.endSession(session.id, reason)).session) } catch (e) { ending.current = false; setError(e.message) }
  }, [session.id, onEnded])
  const left = Math.max(0, new Date(session.endsAt).getTime() - now)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  useEffect(() => { if (left === 0) end('completed') }, [left, end])

  const mm = String(Math.floor(left / 60000)).padStart(2, '0')
  const ss = String(Math.floor((left % 60000) / 1000)).padStart(2, '0')
  const total = session.plannedMinutes * 60000
  const pct = Math.min(100, ((total - left) / total) * 100)
  return (
    <div className="flex flex-col items-center gap-6 max-w-md mx-auto text-center py-6">
      {session.goalLabel && <Chip tone="primary">{session.goalLabel}</Chip>}
      <div className="relative w-56 h-56" role="timer" aria-label={`${mm} minutes ${ss} seconds left`}>
        <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90" aria-hidden="true">
          <circle cx="50" cy="50" r="45" fill="none" stroke="color-mix(in srgb, var(--color-text) 10%, transparent)" strokeWidth="4" />
          <circle cx="50" cy="50" r="45" fill="none" stroke="var(--color-primary)" strokeWidth="4" strokeLinecap="round" strokeDasharray={`${(pct / 100) * 283} 283`} />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center font-serif text-5xl tabular-nums">{mm}:{ss}</div>
      </div>
      {session.parkedThought && <p className="text-sm" style={muted}>Your thought is parked. It's safe until this ends.</p>}
      {error && <ErrorBox message={error} onRetry={() => end('stopped')} />}
      <Button variant="ghost" onClick={() => end('stopped')}><Pause size={14} /> End early</Button>
    </div>
  )
}

function CheckIn({ session, onDone }) {
  const [outcome, setOutcome] = useState(null)
  const [note, setNote] = useState('')
  const [win, setWin] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  const navigate = useNavigate()

  const save = async () => {
    setBusy(true); setError('')
    try { setResult(await futureYouApi.checkIn(session.id, { outcome, note, keepAsWin: outcome !== 'not_today' && win })) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  if (result) {
    return (
      <div className="flex flex-col gap-4 max-w-xl">
        <h1 className="font-serif text-3xl">{result.reply}</h1>
        {result.returnedThoughts.length > 0 && (
          <Card className="p-5 flex flex-col gap-3">
            <div className="text-[11px] uppercase tracking-[0.14em]" style={faint}>Your parked thought is back</div>
            {result.returnedThoughts.map((t) => <p key={t.id} className="font-serif text-lg">“{t.text}”</p>)}
            <p className="text-sm" style={muted}>Look at it now, give it a new time, or let it go.</p>
            <Button variant="soft" onClick={() => navigate(`/future-you/parked/${result.returnedThoughts[0].id}`)}>Decide what to do with it</Button>
          </Card>
        )}
        <div className="flex gap-2"><Button onClick={onDone}>Done</Button></div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5 max-w-xl">
      <div>
        <h1 className="font-serif text-3xl">How did it go?</h1>
        <p className="text-sm mt-1" style={muted}>Every answer is okay. Only wins you mark are kept to remind you later.</p>
      </div>
      <PillGroup label="How did it go" value={outcome} onChange={setOutcome} options={[
        { value: 'did_it', label: 'I did it' }, { value: 'some', label: 'Some of it' }, { value: 'not_today', label: 'Not today' },
      ]} />
      <label className="flex flex-col gap-2 text-sm" style={muted}>Anything to remember? (optional)
        <textarea className="fy-area" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Finally understood paging" />
      </label>
      {outcome && outcome !== 'not_today' && (
        <label className="flex items-center gap-3 text-sm min-h-[44px]">
          <input type="checkbox" checked={win} onChange={(e) => setWin(e.target.checked)} className="w-5 h-5" style={{ accentColor: 'var(--color-primary)' }} />
          <Trophy size={16} style={{ color: 'var(--color-primary)' }} /> Keep this as a win I can be reminded of
        </label>
      )}
      {error && <ErrorBox message={error} onRetry={save} />}
      <div className="flex gap-2">
        <Button disabled={!outcome || busy} onClick={save}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button variant="ghost" onClick={onDone}>Skip</Button>
      </div>
    </div>
  )
}

export default function FocusSessionPage() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const [state, setState] = useState(null)
  const [goal, setGoal] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setError('')
    Promise.all([futureYouApi.activeSession(), futureYouApi.settings()])
      .then(([a, s]) => {
        setGoal(s.settings.goal.label)
        const want = params.get('checkin')
        if (a.session) setState({ view: 'running', session: a.session })
        else if (a.needsCheckIn && (!want || want === a.needsCheckIn.id)) setState({ view: 'checkin', session: a.needsCheckIn })
        else if (want) setState({ view: 'checkin', session: { id: want } })
        else setState({ view: 'setup' })
      })
      .catch((e) => setError(e.message))
  }, [params])
  useEffect(() => { load() }, [load])

  if (error) return <ErrorBox message={`Couldn't load your session. ${error}`} onRetry={load} />
  if (!state) return <Loading />
  if (state.view === 'running') return <Running session={state.session} onEnded={(s) => setState({ view: 'checkin', session: s })} />
  if (state.view === 'checkin') return <CheckIn session={state.session} onDone={() => { setParams({}); navigate('/future-you') }} />
  return <Setup goal={goal} onStarted={(s) => setState({ view: 'running', session: s })} />
}
