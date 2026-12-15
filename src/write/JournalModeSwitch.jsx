// src/write/JournalModeSwitch.jsx — Plain | Styled switch shown above /write/journal.
// Plain = the Journal page, Styled = the existing Journal Studio page (?mode=styled).
// Both pages are unchanged; this only links between them.
import { Link, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'

export default function JournalModeSwitch() {
  const { t } = useTranslation()
  const { search } = useLocation()
  const styled = new URLSearchParams(search).get('mode') === 'styled'

  const item = (to, active, label) => (
    <Link to={to} aria-current={active ? 'page' : undefined}
      className="min-h-[40px] px-4 rounded-xl flex items-center text-sm transition-colors"
      style={active
        ? { background: 'var(--color-primary)', color: '#fff', fontWeight: 600 }
        : { color: 'var(--color-text-muted)' }}>
      {label}
    </Link>
  )

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-10 pt-2 flex items-center gap-3">
      <nav aria-label={t('write.modeLabel')} className="inline-flex gap-1 p-1 rounded-2xl"
        style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)' }}>
        {item('/write/journal', !styled, t('write.modePlain'))}
        {item('/write/journal?mode=styled', styled, t('write.modeStyled'))}
      </nav>
      <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
        {styled ? t('write.modeStyledHint') : t('write.modePlainHint')}
      </span>
    </div>
  )
}
