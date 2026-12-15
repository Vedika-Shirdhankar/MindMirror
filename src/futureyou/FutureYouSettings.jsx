// src/futureyou/FutureYouSettings.jsx — tone, goal, quiet hours, proof consent
import { useEffect, useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { futureYouApi } from '../lib/api.js'
import { Button, Card } from '../dayframe/components/ui.jsx'
import { SourceChip, shortDate } from '../memory/MemoryShared.jsx'
import { ErrorBox, Loading, muted, faint } from './shared.jsx'

const TONES = [
  { value: 'gentle', label: 'Gentle', body: 'Calm options. No pressure.', sample: "That's okay. Study can wait until you're ready." },
  { value: 'direct', label: 'Direct', body: 'Clear about what today costs, without the sting.', sample: 'The thought keeps. Study time today does not.' },
  { value: 'blunt', label: 'Blunt', body: 'Straight talk. Says the uncomfortable thing.', sample: "Tonight you'll regret the past and a wasted day. Two regrets instead of one." },
]

export default function FutureYouSettings() {
  const [s, setS] = useState(null)
  const [hidden, setHidden] = useState([])
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')

  const load = () => {
    setError('')
    Promise.all([futureYouApi.settings(), futureYouApi.hiddenProof()])
      .then(([a, h]) => { setS(a.settings); setHidden(h.items) })
      .catch((e) => setError(e.message))
  }
  useEffect(load, [])

  const save = async (patch) => {
    setSaved(''); setError('')
    const before = s
    setS((cur) => ({ ...cur, ...patch, goal: { ...cur.goal, ...(patch.goal || {}) } })) // update the UI right away
    try { const r = await futureYouApi.saveSettings(patch); setS(r.settings); setSaved('Saved') } catch (e) { setS(before); setError(`Couldn't save. ${e.message}`) }
  }

  if (error && !s) return <ErrorBox message={error} onRetry={load} />
  if (!s) return <Loading />

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div>
        <h1 className="font-serif text-3xl">Future You, your way</h1>
        <p className="text-sm mt-1" style={muted}>Future You only appears when you open it. Nothing here guesses how you feel.</p>
      </div>

      <Card className="p-5 flex flex-col gap-3">
        <h2 className="font-serif text-xl">How should Future You talk to you?</h2>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">Tone</legend>
          {TONES.map((t) => (
            <label key={t.value} className="flex gap-3 items-start rounded-2xl p-3 cursor-pointer"
              style={s.tone === t.value ? { background: 'color-mix(in srgb, var(--color-primary) 9%, transparent)', border: '1px solid var(--color-primary)' } : { border: '1px solid color-mix(in srgb, var(--color-text) 10%, transparent)' }}>
              <input type="radio" name="tone" className="mt-1 w-5 h-5" style={{ accentColor: 'var(--color-primary)' }} checked={s.tone === t.value} onChange={() => save({ tone: t.value })} />
              <span>
                <span className="block font-medium">{t.label}</span>
                <span className="block text-sm" style={muted}>{t.body}</span>
                <span className="block text-sm font-serif mt-1" style={faint}>“{t.sample}”</span>
              </span>
            </label>
          ))}
        </fieldset>
        <p className="text-xs flex gap-2" style={muted}><ShieldCheck size={14} className="shrink-0" /> Blunt is about the plan, never about you as a person. If something you park sounds really heavy, support comes first.</p>
      </Card>

      <Card className="p-5 flex flex-col gap-3">
        <h2 className="font-serif text-xl">What are you working towards?</h2>
        <form className="grid sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] gap-3 items-end"
          onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); save({ goal: { label: f.get('label'), date: f.get('date') } }) }}>
          <label className="flex flex-col gap-1 text-xs" style={muted}>Goal
            <input name="label" className="fy-input" maxLength={80} defaultValue={s.goal.label} placeholder="e.g. OS exam" />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={muted}>Date (optional)
            <input name="date" type="date" className="fy-input" defaultValue={s.goal.date} />
          </label>
          <Button type="submit">Save goal</Button>
        </form>
        <p className="text-xs" style={faint}>Used for the countdown and to look for “you've done this before” entries.</p>
      </Card>

      <Card className="p-5 flex flex-col gap-4">
        <h2 className="font-serif text-xl">Reminders and proof</h2>
        <div className="grid grid-cols-2 gap-3 max-w-sm">
          <label className="flex flex-col gap-1 text-xs" style={muted}>Quiet from
            <input type="time" className="fy-input" defaultValue={s.quietStart} onBlur={(e) => e.target.value !== s.quietStart && save({ quietStart: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={muted}>until
            <input type="time" className="fy-input" defaultValue={s.quietEnd} onBlur={(e) => e.target.value !== s.quietEnd && save({ quietEnd: e.target.value })} />
          </label>
        </div>
        <label className="flex items-start gap-3 min-h-[44px] text-sm">
          <input type="checkbox" className="w-5 h-5 mt-0.5" style={{ accentColor: 'var(--color-primary)' }} checked={s.useProof} onChange={(e) => save({ useProof: e.target.checked })} />
          <span>Use my past entries as proof<span className="block text-xs" style={faint}>You approve each pair before its words are shown.</span></span>
        </label>
        <label className="flex items-start gap-3 min-h-[44px] text-sm">
          <input type="checkbox" className="w-5 h-5 mt-0.5" style={{ accentColor: 'var(--color-primary)' }} checked={s.showFutureSelf} onChange={(e) => save({ showFutureSelf: e.target.checked })} />
          <span>Show my Future Self message on the card</span>
        </label>
        {hidden.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="text-sm font-medium">Never used as proof ({hidden.length})</div>
            {hidden.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2"><SourceChip type={m.sourceType} /> {shortDate(m.date)} · {m.title}</span>
                <Button size="sm" variant="ghost" onClick={async () => { await futureYouApi.unhideProof(m.id); setHidden((h) => h.filter((x) => x.id !== m.id)) }}>Allow again</Button>
              </div>
            ))}
          </div>
        )}
      </Card>
      {error && <ErrorBox message={error} />}
      <p role="status" className="text-sm" style={muted}>{saved}</p>
    </div>
  )
}
