// src/pages/SettingsShell.jsx — Settings with categories: Account (/settings, the existing
// Settings page) and Appearance (/settings/appearance, the existing Appearance page).
// Old /appearance redirects to /settings/appearance (App.jsx). Both pages are unchanged.
import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import Settings from './Settings.jsx'
import Appearance from './Appearance.jsx'

export default function SettingsShell({ category = 'account' }) {
  const { t } = useTranslation()
  const tabs = [
    { to: '/settings', label: t('settings.categoryAccount') },
    { to: '/settings/appearance', label: t('settings.categoryAppearance') },
  ]
  return (
    <>
      <nav aria-label={t('settings.categoriesLabel')} className="flex flex-wrap justify-center gap-2 px-6 pt-6">
        {tabs.map((tab) => (
          <NavLink key={tab.to} to={tab.to} end
            className="min-h-[40px] inline-flex items-center px-4 rounded-full text-sm"
            style={({ isActive }) => (isActive
              ? { background: 'var(--color-primary)', color: '#fff', fontWeight: 600 }
              : { background: 'color-mix(in srgb, var(--color-text) 6%, transparent)', color: 'var(--color-text)' })}>
            {tab.label}
          </NavLink>
        ))}
      </nav>
      {category === 'appearance' ? <Appearance /> : <Settings />}
    </>
  )
}
