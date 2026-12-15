// src/dayframe/components/ui.jsx — small shared building blocks for DayFrame
import { useEffect, useState } from 'react'
import { X, FileText, Loader2 } from 'lucide-react'
import { fetchDayFrameImage } from '../../lib/api.js'

export function Card({ className = '', style, children, ...rest }) {
  return (
    <div
      className={`rounded-3xl ${className}`}
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-surface-border, rgba(0,0,0,0.06))',
        boxShadow: '0 6px 30px rgba(36,59,58,0.05)',
        backdropFilter: 'blur(12px)',
        ...style,
      }}
      {...rest}
    >
      {children}
    </div>
  )
}

export function Button({ variant = 'primary', size = 'md', className = '', children, ...rest }) {
  const sizes = { sm: 'px-3 py-1.5 text-xs', md: 'px-4 py-2.5 text-sm', lg: 'px-6 py-3 text-sm' }
  const styles = {
    primary: { background: 'var(--color-primary)', color: '#fff', boxShadow: '0 6px 18px rgba(0,0,0,0.10)' },
    soft: { background: 'color-mix(in srgb, var(--color-primary) 10%, transparent)', color: 'var(--color-primary)' },
    ghost: { background: 'transparent', color: 'var(--color-text-muted)', border: '1px solid var(--color-surface-border, color-mix(in srgb, var(--color-text) 14%, transparent))' },
    danger: { background: 'rgba(200,70,70,0.08)', color: '#B4413C', border: '1px solid rgba(200,70,70,0.2)' },
  }
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-2xl font-medium transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none ${sizes[size]} ${className}`}
      style={styles[variant]}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Chip({ children, tone = 'neutral', className = '' }) {
  const tones = {
    neutral: { background: 'color-mix(in srgb, var(--color-text) 7%, transparent)', color: 'var(--color-text-muted)' },
    primary: { background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)', color: 'var(--color-primary)' },
    accent: { background: 'color-mix(in srgb, var(--color-accent) 16%, transparent)', color: 'var(--color-text)' },
    warn: { background: 'rgba(217,130,43,0.12)', color: '#9A5A12' },
    ok: { background: 'rgba(82,150,114,0.12)', color: '#3E7A59' },
  }
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium ${className}`} style={tones[tone]}>
      {children}
    </span>
  )
}

const CONFIDENCE = {
  high: { label: 'Clear', tone: 'ok' },
  medium: { label: 'Some guesses', tone: 'warn' },
  low: { label: 'Hard to read', tone: 'warn' },
  empty: { label: 'Blank', tone: 'neutral' },
}
export function ConfidenceChip({ level }) {
  const c = CONFIDENCE[level]
  if (!c) return null
  return <Chip tone={c.tone}>{c.label}</Chip>
}

export function Modal({ open, onClose, title, children, wide = false }) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0" style={{ background: 'rgba(20,24,24,0.45)', backdropFilter: 'blur(4px)' }} onClick={onClose} />
      <div
        className={`relative w-full ${wide ? 'max-w-4xl' : 'max-w-lg'} max-h-[90vh] overflow-y-auto rounded-3xl p-6`}
        style={{ background: 'var(--color-bg)', color: 'var(--color-text)', boxShadow: '0 30px 80px rgba(0,0,0,0.25)' }}
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <h3 className="font-serif text-xl" style={{ color: 'var(--color-text)' }}>{title}</h3>
          <button onClick={onClose} className="p-1.5 rounded-full hover:bg-black/5" aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Loads a private page image through the authenticated API. */
export function useAuthedImage(apiPath) {
  const [state, setState] = useState({ url: null, type: null, error: null, loading: Boolean(apiPath) })
  useEffect(() => {
    let alive = true
    if (!apiPath) { setState({ url: null, type: null, error: null, loading: false }); return undefined }
    setState((s) => ({ ...s, loading: true }))
    fetchDayFrameImage(apiPath)
      .then((r) => alive && setState({ url: r.url, type: r.type, error: null, loading: false }))
      .catch((e) => alive && setState({ url: null, type: null, error: e.message, loading: false }))
    return () => { alive = false }
  }, [apiPath])
  return state
}

export function AuthImage({ src, alt, className = '', style, onClick }) {
  const { url, type, loading, error } = useAuthedImage(src)
  if (loading) {
    return (
      <div className={`flex items-center justify-center ${className}`} style={{ background: '#F6F1E8', ...style }}>
        <Loader2 size={18} className="animate-spin" style={{ color: 'var(--color-text-faint)' }} />
      </div>
    )
  }
  if (error || !url) {
    return <div className={`flex items-center justify-center text-xs ${className}`} style={{ background: '#F6F1E8', color: 'var(--color-text-faint)', ...style }}>Image unavailable</div>
  }
  if (type === 'application/pdf') {
    return (
      <a href={url} target="_blank" rel="noreferrer" className={`flex flex-col items-center justify-center gap-2 text-xs ${className}`} style={{ background: '#F6F1E8', color: 'var(--color-text-muted)', ...style }}>
        <FileText size={26} /> Open PDF
      </a>
    )
  }
  return <img src={url} alt={alt} className={className} style={style} onClick={onClick} draggable={false} />
}

export function SectionTitle({ eyebrow, title, action }) {
  return (
    <div className="flex items-end justify-between gap-3 mb-4">
      <div>
        {eyebrow && <div className="text-[11px] uppercase tracking-[0.14em] mb-1" style={{ color: 'var(--color-text-faint)' }}>{eyebrow}</div>}
        <h2 className="font-serif text-xl" style={{ color: 'var(--color-text)' }}>{title}</h2>
      </div>
      {action}
    </div>
  )
}

export function Spinner({ label }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
      <div className="relative w-14 h-14">
        <div className="absolute inset-0 rounded-full" style={{ border: '2px solid color-mix(in srgb, var(--color-primary) 18%, transparent)' }} />
        <div className="absolute inset-0 rounded-full animate-spin" style={{ border: '2px solid transparent', borderTopColor: 'var(--color-primary)' }} />
      </div>
      {label && <p className="text-sm max-w-xs" style={{ color: 'var(--color-text-muted)' }}>{label}</p>}
    </div>
  )
}

export function formatJournalDate(iso, opts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, opts)
}
