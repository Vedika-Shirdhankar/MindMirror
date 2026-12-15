// src/pages/Memory.jsx — Memory Intelligence: Ask · Journeys · Reflections · Chapters · Graph · Numbers
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import '@fontsource/fraunces/400.css'
import '@fontsource/fraunces/600.css'
import { MessageSquareText, Route, Sparkles, BookMarked, Network, BarChart3, RefreshCw, Clock } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import AskPast from '../memory/AskPast.jsx'
import Journeys from '../memory/Journeys.jsx'
import ReflectionStudio from '../memory/ReflectionStudio.jsx'
import LifeChapters from '../memory/LifeChapters.jsx'
import MemoryGraph from '../memory/MemoryGraph.jsx'
import LifeInNumbers from '../memory/LifeInNumbers.jsx'
import Timeline from './Timeline.jsx'

const TABS = [
  { id: 'ask', label: 'Talk to your past', icon: MessageSquareText, Comp: AskPast },
  // The existing Timeline page (its old URL /timeline still works). It reads journal entries
  // directly, so it doesn't wait for the memory sync.
  { id: 'timeline', label: 'Timeline', icon: Clock, Comp: Timeline, noSyncWait: true },
  { id: 'journeys', label: 'Journeys', icon: Route, Comp: Journeys },
  { id: 'reflect', label: 'Reflection Studio', icon: Sparkles, Comp: ReflectionStudio },
  { id: 'chapters', label: 'Life Chapters', icon: BookMarked, Comp: LifeChapters },
  { id: 'graph', label: 'Memory Graph', icon: Network, Comp: MemoryGraph },
  { id: 'numbers', label: 'Life in Numbers', icon: BarChart3, Comp: LifeInNumbers },
]

export default function Memory() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.id === params.get('tab')) || TABS[0]
  // No AI on open: the views read the index as it is (the server brings it up to date without
  // AI). 'Update memories' runs the full update, which can make embeddings, only on click.
  const [syncState, setSyncState] = useState('idle') // idle | syncing | ready | error
  const [syncKey, setSyncKey] = useState(0)
  const updateMemories = () => {
    setSyncState('syncing')
    memoryApi.sync()
      .then(() => { setSyncState('ready'); setSyncKey((k) => k + 1) })
      .catch(() => setSyncState('error'))
  }

  const Comp = tab.Comp
  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 md:py-10 flex flex-col gap-7">
      <header className="flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.2em] mb-2" style={{ color: 'var(--color-primary)' }}>Your memories</div>
          <h1 className="font-serif text-4xl md:text-5xl" style={{ color: 'var(--color-text)', letterSpacing: '-0.02em' }}>Memory</h1>
          <p className="text-sm mt-2 max-w-xl" style={{ color: 'var(--color-text-muted)' }}>
            Everything you've written, spoken, recorded and handwritten — connected across time, and only ever described in your own words.
          </p>
        </div>
        <button onClick={updateMemories} disabled={syncState === 'syncing'} className="self-start md:self-auto text-xs flex items-center gap-1.5 px-3 min-h-[36px] rounded-full"
          style={{ background: 'color-mix(in srgb, var(--color-text) 6%, transparent)', color: 'var(--color-text-muted)' }} title="Re-index new and edited entries (may use AI to link related memories)">
          <RefreshCw size={12} className={syncState === 'syncing' ? 'animate-spin' : ''} />
          {syncState === 'syncing' ? 'Updating memories…' : syncState === 'error' ? 'Couldn’t update — retry' : syncState === 'ready' ? 'Memories up to date' : 'Update memories'}
        </button>
      </header>

      <nav className="flex gap-1 overflow-x-auto pb-1 -mx-1 px-1" role="tablist" aria-label="Memory sections">
        {TABS.map((t) => {
          const Icon = t.icon
          const active = t.id === tab.id
          return (
            <button key={t.id} role="tab" aria-selected={active} onClick={() => setParams({ tab: t.id }, { replace: true })}
              className="flex items-center gap-2 px-4 py-2 rounded-2xl text-sm whitespace-nowrap transition-all"
              style={{ background: active ? 'var(--color-primary)' : 'transparent', color: active ? '#fff' : 'var(--color-text-muted)', boxShadow: active ? '0 6px 18px rgba(0,0,0,0.12)' : 'none' }}>
              <Icon size={15} /> {t.label}
            </button>
          )
        })}
      </nav>

      {syncState === 'syncing' && tab.id !== 'ask' && !tab.noSyncWait ? null : <Comp key={`${tab.id}:${syncKey}`} />}
      {syncState === 'syncing' && tab.id !== 'ask' && !tab.noSyncWait && (
        <div className="py-16 text-center text-sm" style={{ color: 'var(--color-text-faint)' }}>Gathering your memories…</div>
      )}
    </div>
  )
}
