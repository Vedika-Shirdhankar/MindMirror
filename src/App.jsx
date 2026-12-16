import { Routes, Route, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import Layout from './components/Layout.jsx'
import Dashboard from './pages/Dashboard.jsx'
import Companion from './pages/Companion.jsx'
import Patterns from './pages/Patterns.jsx'
import Growth from './pages/Growth.jsx'
import Journal from './pages/Journal.jsx'
import Analytics from './pages/Analytics.jsx'
import MindGames from './pages/MindGames.jsx'
import Landing from './pages/Landing.jsx'
import About from './pages/About.jsx'
import HowItWorks from './pages/HowItWorks.jsx'
import ForYou from './pages/ForYou.jsx'
import VideoReflections from './pages/VideoReflections.jsx'
import LetterFromMirror from './pages/LetterFromMirror.jsx'
import LifeReport from './pages/LifeReport.jsx'
import SettingsShell from './pages/SettingsShell.jsx'
import Auth from './pages/Auth.jsx'
import Onboarding from './pages/Onboarding.jsx'
import JournalStudio from './pages/JournalStudio.jsx'
import DayFrame from './pages/DayFrame.jsx'
import Write from './pages/Write.jsx'
import PastEntries from './pages/PastEntries.jsx'
import JournalModeSwitch from './write/JournalModeSwitch.jsx'
import Insights from './pages/Insights.jsx'
import CompanionTools from './pages/CompanionTools.jsx'
import Memory from './pages/Memory.jsx'
import FutureYou from './pages/FutureYou.jsx'
import { MemoryViewerProvider } from './memory/MemoryShared.jsx'
import { AuthProvider, useAuth } from './lib/AuthContext.jsx'

// Redirect an old URL to its new home, keeping the query string and hash.
// `add` sets extra query params (e.g. mode=styled) on top of the existing ones.
function RedirectKeepQuery({ to, add = {} }) {
  const { search, hash, state } = useLocation()
  const params = new URLSearchParams(search)
  Object.entries(add).forEach(([k, v]) => params.set(k, v))
  const qs = params.toString()
  return <Navigate to={`${to}${qs ? `?${qs}` : ''}${hash}`} state={state} replace />
}

// /write/journal shows Journal; /write/journal?mode=styled shows the existing Journal Studio page.
function JournalRoute() {
  const [params] = useSearchParams()
  return (
    <>
      <JournalModeSwitch />
      {params.get('mode') === 'styled' ? <JournalStudio /> : <Journal />}
    </>
  )
}

function ProtectedShell() {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: '#fcf9f4' }}>
        <p className="text-sm font-medium" style={{ color: '#4a6556' }}>Connecting to your space…</p>
      </div>
    )
  }

  // Unauthenticated routes: Landing, About, How It Works, For You, Login, Signup
  if (!user) {
    return (
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/about" element={<About />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
        <Route path="/for-you" element={<ForYou />} />
        <Route path="/login" element={<Auth isModal={false} initialMode="login" />} />
        <Route path="/signup" element={<Auth isModal={false} initialMode="signup" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    )
  }

  // Authenticated: redirect /login and /signup back to dashboard
  if (location.pathname === '/login' || location.pathname === '/signup') {
    return <Navigate to="/" replace />
  }

  // Onboarding page rendered fullscreen for minimal calm experience
  if (location.pathname === '/onboarding') {
    return <Onboarding />
  }

  return (
    <Layout user={user}>
      <MemoryViewerProvider>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/companion" element={<Companion />} />
        <Route path="/companion/tools" element={<CompanionTools />} />
        <Route path="/companion/games" element={<MindGames />} />
        {/* Write section (step 1b). Old URLs redirect, keeping ?query and #hash. */}
        <Route path="/write" element={<Write />} />
        <Route path="/write/daily" element={<DayFrame />} />
        <Route path="/write/journal" element={<JournalRoute />} />
        <Route path="/write/record" element={<VideoReflections />} />
        <Route path="/write/entries" element={<PastEntries />} />
        <Route path="/insights" element={<Insights />} />
        <Route path="/dayframe" element={<RedirectKeepQuery to="/write/daily" />} />
        <Route path="/journal" element={<RedirectKeepQuery to="/write/journal" />} />
        <Route path="/journal-studio" element={<RedirectKeepQuery to="/write/journal" add={{ mode: 'styled' }} />} />
        <Route path="/videos" element={<RedirectKeepQuery to="/write/record" />} />
        <Route path="/memory" element={<Memory />} />
        <Route path="/future-you/*" element={<FutureYou />} />
        {/* Old URLs of pages that now live inside a section (shrunk menus). */}
        <Route path="/anchor" element={<RedirectKeepQuery to="/companion/tools" add={{ tool: 'anchor' }} />} />
        <Route path="/timeline" element={<RedirectKeepQuery to="/memory" add={{ tab: 'timeline' }} />} />
        <Route path="/patterns" element={<Patterns />} />
        <Route path="/growth" element={<Growth />} />
        <Route path="/analytics" element={<Analytics />} />
        <Route path="/mind-games" element={<RedirectKeepQuery to="/companion/games" />} />
        <Route path="/thought-ladder" element={<RedirectKeepQuery to="/companion/tools" add={{ tool: 'thought-ladder' }} />} />
        <Route path="/letters" element={<RedirectKeepQuery to="/future-you/letters" />} />
        <Route path="/letter-from-mirror" element={<LetterFromMirror />} />
        <Route path="/life-report" element={<LifeReport />} />
        <Route path="/appearance" element={<RedirectKeepQuery to="/settings/appearance" />} />
        <Route path="/settings" element={<SettingsShell />} />
        <Route path="/settings/appearance" element={<SettingsShell category="appearance" />} />
        <Route path="/about" element={<About />} />
        <Route path="/how-it-works" element={<HowItWorks />} />
        <Route path="/for-you" element={<ForYou />} />
        <Route path="/why" element={<About />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </MemoryViewerProvider>
    </Layout>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <ProtectedShell />
    </AuthProvider>
  )
}