import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom'
import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  MessageCircle, BookOpen, Clock, BarChart2, TrendingUp,
  Layers, Mail, Settings, Heart, Lock, LogOut, PieChart, Gamepad2, Video, Scroll, Sparkles, Palette, Sun, Home,
  Anchor, Leaf, Search, Bell, PenSquare, NotebookPen, Brain, Compass
} from 'lucide-react'
import NotificationBell from '../futureyou/NotificationBell.jsx'
import CompanionTabs, { isCompanionPath } from '../companion/CompanionTabs.jsx'
import { useAuth } from '../lib/AuthContext.jsx'
import { useTranslation } from 'react-i18next'
import AmbientScene from './AmbientScene.jsx'
import SearchPalette from './SearchPalette.jsx'

// Journal and Journal Studio share the path /write/journal; ?mode=styled tells them apart.
const isStyled = (loc) => new URLSearchParams(loc.search).get('mode') === 'styled'

const memoryTab = (loc) => new URLSearchParams(loc.search).get('tab')
const toolIs = (loc, tool) => loc.pathname === '/companion/tools' && new URLSearchParams(loc.search).get('tool') === tool

// Items with a `match` decide for themselves whether they are the current page (NavLink only
// compares paths, and only sets aria-current when its own path matches). They render as a
// plain Link with aria-current set here; other items stay NavLinks.
function NavItemLink({ item, location, className, children }) {
  if (item.match) {
    const active = item.match(location)
    return <Link to={item.to} aria-current={active ? 'page' : undefined} className={className({ isActive: active })}>{children}</Link>
  }
  return <NavLink to={item.to} end={item.to === '/'} className={className}>{children}</NavLink>
}

export default function Layout({ children, user }) {
  const { logout } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [searchOpen, setSearchOpen] = useState(false)

  useEffect(() => {
    const handleKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault()
        setSearchOpen(prev => !prev)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Sub-pages, each under one of the five sections. Old URLs (/timeline, /anchor, /letters …)
  // redirect to the new ones in App.jsx.
  const sub = {
    companion:      { to: '/companion',                         icon: MessageCircle, label: t('nav.companion'), tagline: t('nav.companionTagline'), match: (loc) => loc.pathname === '/companion' },
    journal:        { to: '/write/journal',                     icon: BookOpen,      label: t('nav.journal'), tagline: t('nav.journalTagline'), match: (loc) => loc.pathname === '/write/journal' && !isStyled(loc) },
    journalStudio:  { to: '/write/journal?mode=styled',         icon: PenSquare,     label: 'Journal Studio', tagline: 'Creative journaling with stickers', match: (loc) => loc.pathname === '/write/journal' && isStyled(loc) },
    dayframe:       { to: '/write/daily',                       icon: NotebookPen,   label: 'DayFrame',       tagline: 'Handwritten daily journal' },
    videos:         { to: '/write/record',                      icon: Video,         label: t('nav.videos'), tagline: t('nav.videosTagline') },
    pastEntries:    { to: '/write/entries',                     icon: Clock,         label: t('pastEntries.title') },
    futureYou:      { to: '/future-you',                        icon: Compass,       label: 'Future You',     tagline: "Stuck in the past? Park it and study", match: (loc) => loc.pathname.startsWith('/future-you') && loc.pathname !== '/future-you/letters' },
    letters:        { to: '/future-you/letters',                icon: Mail,          label: t('nav.futureLetters'), tagline: t('nav.futureLettersTagline') },
    memory:         { to: '/memory',                            icon: Brain,         label: 'Memory',         tagline: 'Talk to your past, chapters, graph', match: (loc) => loc.pathname === '/memory' && memoryTab(loc) !== 'timeline' },
    timeline:       { to: '/memory?tab=timeline',               icon: Clock,         label: t('nav.timeline'), tagline: t('nav.timelineTagline'), match: (loc) => loc.pathname === '/memory' && memoryTab(loc) === 'timeline' },
    anchor:         { to: '/companion/tools?tool=anchor',       icon: Anchor,        label: t('nav.anchor'), tagline: t('nav.anchorTagline'), match: (loc) => toolIs(loc, 'anchor') },
    thoughtLadder:  { to: '/companion/tools?tool=thought-ladder', icon: Layers,      label: t('nav.thoughtLadder'), tagline: t('nav.thoughtLadderTagline'), match: (loc) => toolIs(loc, 'thought-ladder') },
    mindGames:      { to: '/companion/games',                   icon: Gamepad2,      label: t('nav.mindGames'), tagline: t('nav.mindGamesTagline') },
    lifeReport:     { to: '/life-report',                       icon: Sparkles,      label: t('nav.lifeReport'), tagline: t('nav.lifeReportTagline') },
    letterFromMirror: { to: '/letter-from-mirror',              icon: Scroll,        label: t('nav.letterFromMirror'), tagline: t('nav.letterFromMirrorTagline') },
    patterns:       { to: '/patterns',                          icon: BarChart2,     label: t('nav.patterns'), tagline: t('nav.patternsTagline') },
    growth:         { to: '/growth',                            icon: TrendingUp,    label: t('nav.growth'), tagline: t('nav.growthTagline') },
    analytics:      { to: '/analytics',                         icon: PieChart,      label: t('nav.analytics'), tagline: t('nav.analyticsTagline') },
  }

  // The five sections. The sidebar and the mobile bar show only these (+ logo/Home, profile/Settings).
  // The sub-pages of the section you are in are listed under it, so every page is 2 clicks away.
  const INSIGHT_PATHS = ['/insights', '/analytics', '/patterns', '/growth', '/life-report', '/letter-from-mirror']
  const sections = [
    { id: 'write',      to: '/write',      icon: PenSquare,     label: t('nav.sectionWrite'),
      match: (loc) => loc.pathname.startsWith('/write'),
      items: [sub.journal, sub.journalStudio, sub.dayframe, sub.videos, sub.pastEntries] },
    { id: 'companion',  to: '/companion',  icon: MessageCircle, label: t('nav.sectionCompanion'),
      match: (loc) => isCompanionPath(loc.pathname),
      items: [sub.companion, sub.thoughtLadder, sub.anchor, sub.mindGames] },
    { id: 'future-you', to: '/future-you', icon: Compass,       label: t('nav.sectionFutureYou'),
      match: (loc) => loc.pathname.startsWith('/future-you'),
      items: [sub.futureYou, sub.letters] },
    { id: 'memory',     to: '/memory',     icon: Brain,         label: t('nav.sectionMemory'),
      match: (loc) => loc.pathname === '/memory',
      items: [sub.memory, sub.timeline] },
    { id: 'insights',   to: '/insights',   icon: BarChart2,     label: t('nav.sectionInsights'),
      match: (loc) => INSIGHT_PATHS.includes(loc.pathname),
      items: [sub.analytics, sub.patterns, sub.growth, sub.lifeReport, sub.letterFromMirror] },
  ]
  const currentSection = sections.find(s => s.match(location))

  const QUOTES = [
    "You are capable of amazing things.",
    "Every day is a fresh start.",
    "Take a deep breath. You're doing great.",
    "Your potential is endless.",
    "Progress, not perfection.",
    "You are stronger than you think."
  ];
  const [quoteIndex, setQuoteIndex] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      setQuoteIndex((prev) => (prev + 1) % QUOTES.length);
    }, 8000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="app-shell flex h-screen overflow-hidden" style={{ background: 'var(--color-bg)' }}>
      <AmbientScene />

      {/* Sidebar */}
      <aside className="app-sidebar w-64 flex-shrink-0 flex flex-col py-6 px-4 border-r z-10 bg-white/55 backdrop-blur-xl border-black/5 shadow-[8px_0_30px_rgba(36,59,58,0.04)]">
        {/* Warm Logo Header */}
        <Link to="/" aria-label={`${t('app.name')} – ${t('nav.dashboard')}`} className="flex items-center gap-3 px-2 mb-6 rounded-2xl">
          <img
            src="/mindmirror-logo.png"
            alt="MindMirror Logo"
            className="w-10 h-10 rounded-2xl object-cover shadow-md shadow-primary/20 border border-white/40"
          />
          <div>
            <span className="font-bold text-base text-text tracking-tight block">{t('app.name')}</span>
            <span className="text-[11px] text-text/50 font-medium block -mt-0.5">{t('app.tagline')}</span>
          </div>
        </Link>

        {/* Navigation list: five sections; the current one shows its pages */}
        <nav className="flex flex-col gap-1 flex-1 overflow-y-auto pr-1" aria-label="Main">
          {sections.map((section) => {
            const { id, to, icon: Icon, label, items } = section
            const inSection = currentSection?.id === id
            const exact = location.pathname === to && !location.search
            return (
              <div key={id} className="flex flex-col gap-1">
                <Link
                  to={to}
                  aria-current={exact ? 'page' : inSection ? 'true' : undefined}
                  className={`group flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-sm transition-all duration-200 ${
                    inSection
                      ? 'font-semibold bg-primary/15 text-primary border border-primary/25 shadow-md shadow-primary/5'
                      : 'text-text/70 hover:text-text hover:bg-primary/5'
                  }`}
                >
                  <Icon size={16} className="transition-transform duration-200 group-hover:scale-110 flex-shrink-0" />
                  <span className="truncate leading-tight">{label}</span>
                </Link>
                {inSection && (
                  <ul className="flex flex-col gap-0.5 ml-5 pl-3 border-l border-primary/15 mb-1" aria-label={label}>
                    {items.map((item) => { const { to: itemTo, icon: ItemIcon, label: itemLabel, tagline } = item; return (
                      <li key={itemTo}>
                        <NavItemLink
                          item={item}
                          location={location}
                          className={({ isActive }) =>
                            `group flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition-all duration-200 ${
                              isActive ? 'font-semibold bg-primary/10 text-primary' : 'text-text/70 hover:text-text hover:bg-primary/5'
                            }`
                          }
                        >
                          <ItemIcon size={14} className="flex-shrink-0" />
                          <div className="min-w-0">
                            <div className="truncate leading-tight">{itemLabel}</div>
                            {tagline && <div className="text-[10px] text-text/40 font-normal truncate mt-0.5">{tagline}</div>}
                          </div>
                        </NavItemLink>
                      </li>
                    )})}
                  </ul>
                )}
              </div>
            )
          })}
        </nav>

        {/* Bottom Menu */}
        <div className="flex flex-col gap-1 mt-4 pt-4 border-t border-black/5">
          <NavLink
            to="/settings/appearance"
            className={({ isActive }) =>
              `flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
                isActive ? 'bg-primary/10 text-primary' : 'text-text/60 hover:text-text hover:bg-primary/5'
              }`
            }
          >
            <Palette size={15} />
            {t('nav.personalizeSpace')}
          </NavLink>

          <NavLink
            to="/settings"
            end
            className={({ isActive }) =>
              `flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium transition-all ${
                isActive ? 'bg-primary/10 text-primary' : 'text-text/60 hover:text-text hover:bg-primary/5'
              }`
            }
          >
            <Settings size={15} />
            {t('nav.settingsAccount')}
          </NavLink>

          <button
            onClick={logout}
            className="flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs text-text/60 hover:text-text hover:bg-primary/5 transition-all text-left"
          >
            <LogOut size={15} />
            {t('nav.logOut')}
          </button>
        </div>

        {/* User Card */}
        <div className="mt-4 p-3 rounded-2xl bg-primary/5 border border-primary/10 flex items-center gap-3 cursor-pointer hover:bg-primary/10 transition-colors" onClick={() => navigate('/settings')}>
          <div className="w-8 h-8 rounded-full bg-primary/20 border border-primary/30 flex items-center justify-center font-bold text-xs text-primary overflow-hidden">
            {user?.avatar ? (
              <img src={user.avatar} alt="Profile" className="w-full h-full object-cover" />
            ) : (
              user?.name ? user.name[0].toUpperCase() : 'M'
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-text truncate">{user?.name || 'Welcome'}</p>
            <p className="text-[10px] text-text/50 truncate">{t('app.warmthProgress')}</p>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 overflow-y-auto relative z-10">
        <header className="app-topbar flex items-center justify-between px-6 lg:px-10 py-4">
          <button onClick={() => setSearchOpen(true)} className="app-search group hidden sm:flex items-center justify-between rounded-full px-4 py-2 w-72 text-left transition-all duration-300 hover:bg-white/90 hover:shadow-md hover:border-primary/30" aria-label="Search reflections in your journal">
            <div className="flex items-center gap-2.5">
              <Search size={15} className="text-text/40 group-hover:text-primary transition-colors duration-300" />
              <span className="text-xs text-text/40 group-hover:text-text/70 transition-colors duration-300">{t('journal.searchPlaceholder')}</span>
            </div>
            <kbd className="hidden lg:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-black/5 border border-black/5 text-[10px] text-text/40 font-medium font-sans group-hover:bg-primary/5 group-hover:text-primary/70 group-hover:border-primary/10 transition-colors duration-300">
              <span className="text-[10px]">⌘</span>K
            </kbd>
          </button>
          {isCompanionPath(location.pathname) && <div className="mx-auto sm:mx-4"><CompanionTabs /></div>}
          <div className="flex items-center gap-4 ml-auto">
            <NotificationBell fallbackQuote={QUOTES[quoteIndex]} />
            <button onClick={() => navigate('/settings')} className="flex items-center gap-2 hover:bg-black/5 p-1.5 pr-3 rounded-full transition-colors">
              <div className="w-8 h-8 rounded-full bg-primary text-white flex items-center justify-center text-xs font-semibold overflow-hidden border border-primary/20">
                {user?.avatar ? (
                  <img src={user.avatar} alt="Profile" className="w-full h-full object-cover" />
                ) : (
                  user?.name?.[0]?.toUpperCase() || 'M'
                )}
              </div>
              <span className="hidden md:block text-xs font-medium text-text/80">Hi, {user?.name?.split(' ')[0] || 'there'}</span>
            </button>
          </div>
        </header>
        {currentSection && (
          // Mobile only: the pages of the current section, so each page is 2 taps away.
          <nav className="mobile-subnav" aria-label={currentSection.label}>
            {currentSection.items.map((item) => (
              <NavItemLink key={item.to} item={item} location={location}
                className={({ isActive }) => isActive ? 'mobile-subnav-link active' : 'mobile-subnav-link'}>
                {item.label}
              </NavItemLink>
            ))}
          </nav>
        )}
        <AnimatePresence mode="wait">
          <motion.div
            key={location.pathname}
            className="page-transition"
            initial={{ opacity: 0, y: 10, filter: 'blur(4px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -5, filter: 'blur(3px)' }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          >
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
      <SearchPalette isOpen={searchOpen} onClose={() => setSearchOpen(false)} />

      <nav className="mobile-nav" aria-label="Mobile navigation">
        <NavLink to="/" end className={({ isActive }) => isActive ? 'mobile-nav-link active' : 'mobile-nav-link'}>
          <Home size={17} />
          <span>{t('nav.dashboard')}</span>
        </NavLink>
        {sections.map(({ id, to, icon: Icon, label }) => {
          const active = currentSection?.id === id
          return (
            <Link key={id} to={to} aria-current={location.pathname === to && !location.search ? 'page' : active ? 'true' : undefined} className={active ? 'mobile-nav-link active' : 'mobile-nav-link'}>
              <Icon size={17} />
              <span>{label}</span>
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
