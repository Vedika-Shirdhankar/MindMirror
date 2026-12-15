// src/futureyou/NotificationBell.jsx — header bell: returned thoughts + pending check-ins.
// Never shows what a parked thought says, only that it is back.
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, Sparkles } from 'lucide-react'
import { futureYouApi } from '../lib/api.js'

export default function NotificationBell({ fallbackQuote }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const ref = useRef(null)

  const load = useCallback(() => {
    futureYouApi.notifications().then((r) => { setData(r); setError(false) }).catch(() => setError(true))
  }, [])
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t) }, [load])
  useEffect(() => {
    if (!open) return undefined
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'mousedown' && ref.current && !ref.current.contains(e.target))) setOpen(false) }
    window.addEventListener('keydown', close); window.addEventListener('mousedown', close)
    return () => { window.removeEventListener('keydown', close); window.removeEventListener('mousedown', close) }
  }, [open])

  const unread = data?.unreadCount || 0
  const items = data?.items || []
  const toggle = () => { setOpen((o) => !o); if (!open) load() }
  const markAll = async () => { try { await futureYouApi.markSeen(); load() } catch { /* badge stays */ } }

  return (
    <div className="relative" ref={ref}>
      <button onClick={toggle} className="icon-button relative" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} aria-expanded={open} aria-haspopup="true">
        <Bell size={16} />
        {unread > 0 && (
          <span aria-hidden="true" className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full text-[10px] font-bold flex items-center justify-center" style={{ background: 'var(--color-primary)', color: '#fff' }}>{unread}</span>
        )}
      </button>
      {open && (
        <section aria-label="Notifications" className="absolute right-0 top-11 w-80 rounded-2xl border p-2 text-sm shadow-2xl z-50"
          style={{ background: 'var(--color-bg)', color: 'var(--color-text)', borderColor: 'color-mix(in srgb, var(--color-primary) 20%, transparent)' }}>
          <div className="flex items-center justify-between px-3 py-2">
            <span className="font-medium">Notifications</span>
            {unread > 0 && <button onClick={markAll} className="text-xs min-h-[36px] px-2" style={{ color: 'var(--color-primary)' }}>Mark all read</button>}
          </div>
          {error && <p className="px-3 py-2 text-xs" style={{ color: '#9B3A35' }}>Couldn't load notifications.</p>}
          {items.length === 0 && !error && (
            <div className="px-3 py-3 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              <div className="flex items-center gap-2 mb-1" style={{ color: 'var(--color-primary)' }}><Sparkles size={14} /> A gentle reminder</div>
              <p className="italic">“{fallbackQuote}”</p>
            </div>
          )}
          <ul>
            {items.map((n) => (
              <li key={n.id}>
                <button onClick={() => { setOpen(false); navigate(n.href) }} className="w-full text-left flex gap-3 px-3 py-2.5 rounded-xl hover:bg-black/5">
                  <span aria-hidden="true" className="w-2 h-2 mt-1.5 rounded-full shrink-0" style={{ background: n.unread ? 'var(--color-primary)' : 'transparent' }} />
                  <span>
                    <span className={`block ${n.unread ? 'font-semibold' : ''}`}>{n.title}</span>
                    <span className="block text-xs" style={{ color: 'var(--color-text-muted)' }}>{n.sub}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {data && <div className="px-3 pt-2 pb-1 mt-1 border-t text-[11px]" style={{ color: 'var(--color-text-faint)', borderColor: 'color-mix(in srgb, var(--color-text) 10%, transparent)' }}>In-app only · quiet hours {data.quietHours}</div>}
        </section>
      )}
    </div>
  )
}
