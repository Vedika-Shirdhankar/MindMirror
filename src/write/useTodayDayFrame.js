// src/write/useTodayDayFrame.js — today's DayFrame progress, counted in the browser from the
// existing /api/dayframe/entries list. Used by Home. No AI call.
import { useEffect, useState } from 'react'
import { getDayFrameEntries } from '../lib/api.js'
import { countFilledSections } from '../pages/Write.jsx'

function localIsoDate(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// status: loading | none | started | error
export default function useTodayDayFrame() {
  const [today, setToday] = useState({ status: 'loading', filled: 0 })
  useEffect(() => {
    let cancelled = false
    const iso = localIsoDate()
    getDayFrameEntries({ from: iso, to: iso, limit: 1 })
      .then((res) => {
        if (cancelled) return
        const entry = res?.entries?.[0]
        setToday(entry
          ? { status: 'started', filled: countFilledSections(entry.structuredContent) }
          : { status: 'none', filled: 0 })
      })
      .catch(() => { if (!cancelled) setToday({ status: 'error', filled: 0 }) })
    return () => { cancelled = true }
  }, [])
  return today
}
