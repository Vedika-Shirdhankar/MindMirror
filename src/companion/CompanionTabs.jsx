// src/companion/CompanionTabs.jsx — Chat · Tools · Games, shown in the top bar on Companion pages.
// Links only: each tab is an existing page (Companion, Thought Ladder / Anchor Space, Mind Games).
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

export const COMPANION_TABS = [
  ['chat', '/companion', (p) => p === '/companion'],
  ['tools', '/companion/tools', (p) => p === '/companion/tools'],
  ['games', '/companion/games', (p) => p === '/companion/games'],
]

export const isCompanionPath = (p) => COMPANION_TABS.some(([, , m]) => m(p))

export default function CompanionTabs() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  return (
    <nav aria-label={t('companionTabs.label')} className="inline-flex gap-1 p-1 rounded-2xl"
      style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)' }}>
      {COMPANION_TABS.map(([key, to, match]) => {
        const active = match(pathname)
        return (
          <Link key={key} to={to} aria-current={active ? 'page' : undefined}
            className="min-h-[36px] px-4 rounded-xl flex items-center text-sm transition-colors"
            style={active ? { background: 'var(--color-primary)', color: '#fff', fontWeight: 600 } : { color: 'var(--color-text-muted)' }}>
            {t(`companionTabs.${key}`)}
          </Link>
        )
      })}
    </nav>
  )
}
