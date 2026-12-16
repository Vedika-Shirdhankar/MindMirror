// src/pages/CompanionTools.jsx — /companion/tools. Picks one of the existing tool pages:
// ?tool=thought-ladder → Thought Ladder, ?tool=anchor → Anchor Space. Both pages are unchanged,
// and their old URLs (/thought-ladder, /anchor) still work.
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Layers, Anchor, ArrowLeft, ArrowRight } from 'lucide-react'
import ThoughtLadder from './ThoughtLadder.jsx'
import AnchorSpace from './AnchorSpace.jsx'
import { CalmShortcuts, MindfulnessVideos, ThoughtToCarryCard } from '../home/DashboardParts.jsx'

const TOOLS = {
  'thought-ladder': { Page: ThoughtLadder, icon: Layers, title: 'nav.thoughtLadder', body: 'nav.thoughtLadderTagline' },
  anchor: { Page: AnchorSpace, icon: Anchor, title: 'nav.anchor', body: 'nav.anchorTagline' },
}

export default function CompanionTools() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const tool = TOOLS[params.get('tool')]

  if (tool) {
    const { Page } = tool
    return (
      <>
        <div className="max-w-5xl mx-auto px-6 lg:px-10 pt-2">
          <Link to="/companion/tools" className="inline-flex items-center gap-1.5 text-sm min-h-[44px]" style={{ color: 'var(--color-primary)' }}>
            <ArrowLeft size={14} aria-hidden="true" /> {t('companionTabs.allTools')}
          </Link>
        </div>
        <Page />
      </>
    )
  }

  return (
    <div className="max-w-4xl mx-auto px-6 lg:px-10 py-8">
      <h1 className="text-3xl font-semibold" style={{ color: 'var(--color-text)' }}>{t('companionTabs.toolsTitle')}</h1>
      <p className="mt-1 mb-6 text-sm" style={{ color: 'var(--color-text-muted)' }}>{t('companionTabs.toolsSubtitle')}</p>
      <ul className="grid gap-4 sm:grid-cols-2">
        {Object.entries(TOOLS).map(([key, { icon: Icon, title, body }]) => (
          <li key={key}>
            <Link to={`/companion/tools?tool=${key}`}
              className="flex flex-col gap-2 p-6 rounded-3xl h-full transition-colors hover:bg-black/[0.02]"
              style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)' }}>
              <Icon size={20} aria-hidden="true" style={{ color: 'var(--color-primary)' }} />
              <span className="text-lg font-semibold" style={{ color: 'var(--color-text)' }}>{t(title)}</span>
              <span className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{t(body)}</span>
              <span className="mt-2 inline-flex items-center gap-1 text-sm font-medium" style={{ color: 'var(--color-primary)' }}>
                {t('companionTabs.open')} <ArrowRight size={14} aria-hidden="true" />
              </span>
            </Link>
          </li>
        ))}
      </ul>

      {/* Moved from the old Dashboard: quick resets, a thought to carry, mindfulness videos. */}
      <section className="sanctuary-dashboard mt-10" aria-labelledby="quick-resets">
        <h2 id="quick-resets" className="text-xs font-semibold uppercase tracking-wider mb-3" style={{ color: 'var(--color-text-muted)' }}>{t('companionTabs.quickResets')}</h2>
        <CalmShortcuts />
        <div className="mt-4"><ThoughtToCarryCard /></div>
        <MindfulnessVideos />
      </section>
    </div>
  )
}
