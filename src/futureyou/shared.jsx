// src/futureyou/shared.jsx — small pieces shared by the Future You pages
import { useState } from 'react'
import { AlertCircle, Loader2, Phone, RefreshCw } from 'lucide-react'
import { Button, Card } from '../dayframe/components/ui.jsx'

export const muted = { color: 'var(--color-text-muted)' }
export const faint = { color: 'var(--color-text-faint)' }

/** Accessible single-choice pill group (radio semantics). */
export function PillGroup({ label, options, value, onChange, className = '' }) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex flex-wrap gap-2 ${className}`}>
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className="min-h-[40px] px-4 rounded-full text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            style={on
              ? { background: 'var(--color-primary)', color: '#fff', fontWeight: 600 }
              : { background: 'color-mix(in srgb, var(--color-text) 6%, transparent)', color: 'var(--color-text)', border: '1px solid color-mix(in srgb, var(--color-text) 12%, transparent)' }}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div role="status" className="flex items-center gap-2 py-10 justify-center text-sm" style={muted}>
      <Loader2 size={16} className="animate-spin" /> {label}
    </div>
  )
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl p-4 text-sm" style={{ background: 'rgba(200,70,70,0.08)', color: '#9B3A35', border: '1px solid rgba(200,70,70,0.2)' }}>
      <AlertCircle size={18} className="shrink-0 mt-0.5" />
      <div className="flex-1">{message}</div>
      {onRetry && <Button size="sm" variant="ghost" onClick={onRetry}><RefreshCw size={14} /> Try again</Button>}
    </div>
  )
}

export function Empty({ icon: Icon, title, body, action }) {
  return (
    <Card className="p-8 text-center flex flex-col items-center gap-3">
      {Icon && <Icon size={30} style={{ color: 'var(--color-primary)' }} />}
      <h3 className="font-serif text-xl">{title}</h3>
      <p className="text-sm max-w-sm" style={muted}>{body}</p>
      {action}
    </Card>
  )
}

/** Shown instead of parking when a thought reads like a crisis. */
export function SupportPanel({ support, onContinue, onClose }) {
  return (
    <div className="flex flex-col gap-4" role="alert">
      <p className="text-sm leading-relaxed">
        What you wrote sounds really heavy. Parking it for later might not be the right thing right now — talking to someone could help more.
      </p>
      <p className="text-sm" style={muted}>{support.message}</p>
      <ul className="flex flex-col gap-2">
        {support.resources.map((r) => (
          <li key={r.name}>
            <a href={`tel:${r.contact.replace(/[^\d+]/g, '')}`} className="flex items-center gap-3 rounded-2xl p-3 min-h-[44px]" style={{ background: 'color-mix(in srgb, var(--color-primary) 8%, transparent)', color: 'var(--color-text)' }}>
              <Phone size={16} style={{ color: 'var(--color-primary)' }} />
              <span className="flex-1"><span className="font-medium">{r.name}</span> · {r.contact}</span>
              <span className="text-xs" style={faint}>{r.hours}</span>
            </a>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => { window.location.href = '/companion' }}>Talk it through in Companion</Button>
        <Button variant="ghost" onClick={onClose}>Close</Button>
      </div>
      <button type="button" onClick={onContinue} className="self-start text-xs underline min-h-[44px]" style={muted}>
        I'm safe — park it anyway
      </button>
    </div>
  )
}

const pad = (n) => String(n).padStart(2, '0')
export function localDateInput(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export function localTimeInput(d) { return `${pad(d.getHours())}:${pad(d.getMinutes())}` }

/** Quick presets + exact date/time. Returns the API fields for when a thought comes back. */
export function useReturnPicker(initial) {
  const tonight = () => { const d = new Date(); d.setHours(21, 0, 0, 0); if (d <= new Date()) d.setDate(d.getDate() + 1); return d }
  const tomorrowMorning = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d }
  const startAt = initial?.returnAt ? new Date(initial.returnAt) : tonight()
  const [mode, setMode] = useState(initial?.returnMode === 'after_event' ? 'event' : initial?.returnMode === 'time' ? 'custom' : initial?.returnMode === 'after_session' ? 'session' : 'tonight')
  const [date, setDate] = useState(localDateInput(startAt))
  const [time, setTime] = useState(localTimeInput(startAt))
  const [eventDate, setEventDate] = useState(initial?.returnMode === 'after_event' && initial.returnAt ? localDateInput(new Date(initial.returnAt)) : '')
  const [eventLabel, setEventLabel] = useState(initial?.eventLabel || '')

  const fields = () => {
    if (mode === 'session') return { returnMode: 'after_session' }
    if (mode === 'tonight') return { returnMode: 'time', returnAt: tonight().toISOString() }
    if (mode === 'morning') return { returnMode: 'time', returnAt: tomorrowMorning().toISOString() }
    if (mode === 'event') return { returnMode: 'after_event', eventDate, eventLabel: eventLabel || 'After the event' }
    return { returnMode: 'time', returnAt: new Date(`${date}T${time}`).toISOString() }
  }
  const valid = mode === 'event' ? Boolean(eventDate) : mode === 'custom' ? Boolean(date && time) : true

  const ui = (
    <div className="flex flex-col gap-3">
      <PillGroup
        label="When should it come back?"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'session', label: 'After my next session' },
          { value: 'tonight', label: 'Tonight · 9 pm' },
          { value: 'morning', label: 'Tomorrow morning' },
          { value: 'event', label: 'After an event' },
          { value: 'custom', label: 'Pick a time' },
        ]}
      />
      {mode === 'custom' && (
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-xs" style={muted}>Date
            <input type="date" value={date} min={localDateInput(new Date())} onChange={(e) => setDate(e.target.value)} className="fy-input" />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={muted}>Time
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="fy-input" />
          </label>
        </div>
      )}
      {mode === 'event' && (
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-3">
          <label className="flex flex-col gap-1 text-xs" style={muted}>Event
            <input type="text" value={eventLabel} maxLength={80} placeholder="e.g. OS exam" onChange={(e) => setEventLabel(e.target.value)} className="fy-input" />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={muted}>Date
            <input type="date" value={eventDate} min={localDateInput(new Date())} onChange={(e) => setEventDate(e.target.value)} className="fy-input" />
          </label>
        </div>
      )}
    </div>
  )
  return { ui, fields, valid }
}

export function describeReturn(t) {
  if (t.status === 'released') return 'Let go'
  if (t.status === 'returned') return 'Back now'
  if (t.returnMode === 'after_session') return 'Returns after your next session'
  const when = t.returnAt ? new Date(t.returnAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''
  return t.returnMode === 'after_event' ? `${t.eventLabel || 'After the event'} · ${when}` : `Returns ${when}`
}

export const fyStyles = `
.fy-input{box-sizing:border-box;width:100%;min-height:44px;padding:0 12px;border-radius:14px;background:var(--color-bg);color:var(--color-text);border:1px solid color-mix(in srgb,var(--color-text) 16%,transparent);font:inherit;font-size:14px}
.fy-input:focus-visible,.fy-area:focus-visible{outline:2px solid var(--color-primary);outline-offset:2px}
.fy-area{box-sizing:border-box;width:100%;padding:12px 14px;border-radius:16px;background:var(--color-bg);color:var(--color-text);border:1px solid color-mix(in srgb,var(--color-text) 16%,transparent);font-family:var(--font-serif,Georgia,serif);font-size:15px;line-height:1.5;resize:vertical}
.fy-root button:focus-visible,.fy-root a:focus-visible{outline:2px solid var(--color-primary);outline-offset:2px}
`
