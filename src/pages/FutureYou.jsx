// src/pages/FutureYou.jsx — Future You & Thought Parking (opened by the user, never pushed)
import { useEffect } from 'react'
import { Link, NavLink, Route, Routes } from 'react-router-dom'
import { futureYouApi } from '../lib/api.js'
import FutureYouCard from '../futureyou/FutureYouCard.jsx'
import FocusSessionPage from '../futureyou/FocusSession.jsx'
import ParkedThoughts from '../futureyou/ParkedThoughts.jsx'
import FutureYouSettings from '../futureyou/FutureYouSettings.jsx'
import { fyStyles } from '../futureyou/shared.jsx'
import FutureLetters from './FutureLetters.jsx'

// Letters tab: the existing Future Letters page (its old URL /letters still works).
// The Future Self message is still recorded in Settings; this only points there.
function LettersTab() {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
        Your Future Self message (for hard moments) is in <Link to="/settings" className="underline" style={{ color: 'var(--color-primary)' }}>Settings</Link>.
      </p>
      <FutureLetters />
    </div>
  )
}

const TABS = [
  { to: '/future-you', label: "I'm stuck", end: true },
  { to: '/future-you/session', label: 'Focus' },
  { to: '/future-you/parked', label: 'Parked thoughts' },
  { to: '/future-you/letters', label: 'Letters' },
  { to: '/future-you/settings', label: 'Settings' },
]

export default function FutureYou() {
  // Keep quiet hours and countdowns in the user's own timezone.
  useEffect(() => { futureYouApi.syncTimezone().catch(() => {}) }, [])
  return (
    <div className="fy-root px-6 lg:px-10 py-8 flex flex-col gap-6" style={{ color: 'var(--color-text)' }}>
      <style>{fyStyles}</style>
      <nav aria-label="Future You" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end}
            className="min-h-[40px] inline-flex items-center px-4 rounded-full text-sm"
            style={({ isActive }) => (isActive
              ? { background: 'var(--color-primary)', color: '#fff', fontWeight: 600 }
              : { background: 'color-mix(in srgb, var(--color-text) 6%, transparent)', color: 'var(--color-text)' })}>
            {t.label}
          </NavLink>
        ))}
      </nav>
      <Routes>
        <Route index element={<FutureYouCard />} />
        <Route path="session" element={<FocusSessionPage />} />
        <Route path="parked" element={<ParkedThoughts />} />
        <Route path="parked/:id" element={<ParkedThoughts />} />
        <Route path="settings" element={<FutureYouSettings />} />
        <Route path="letters" element={<LettersTab />} />
      </Routes>
    </div>
  )
}
