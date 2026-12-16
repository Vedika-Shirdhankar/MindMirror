import { useState, useEffect, useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Sparkles, Flame, BookOpen, Compass, Timer,
  ArrowRight, Feather, NotebookPen, Video, BarChart2
} from 'lucide-react'
import { useAuth } from '../lib/AuthContext.jsx'
import * as api from '../lib/api.js'
import { format, differenceInCalendarDays, parseISO } from 'date-fns'
import { futureYouApi } from '../lib/api.js'
import { SECTIONS } from '../dayframe/template.js'
import useTodayDayFrame from '../write/useTodayDayFrame.js'

// Home = the plan's four cards (owner's decision 2026-12-15): Quick Write (greeting, affirmation,
// mood check-in, latest insight), today's Daily Journal, Focus session / Future You, and one
// Insights line. The other old Dashboard parts were MOVED, not deleted:
//   weekly mood chart + week glance → Insights (Week)   · Smart Mood Calendar → Insights (Month)
//   shortcuts, "a thought to carry", mindfulness videos → Companion → Tools
//   recent reflections → Write → Past entries
// No AI call is made from this page.

// ─── Original, in-house affirmations & reflections (rotate daily) ──────────
const AFFIRMATIONS = [
  "You don't have to have it figured out to be doing okay.",
  "Whatever today held, you showed up. That counts.",
  "Small steps still move you forward.",
  "It's safe to slow down here.",
  "You're allowed to take up space with how you feel.",
  "Progress doesn't have to look impressive to be real.",
  "You've gotten through every hard day so far.",
  "Rest is not something you have to earn.",
  "Your feelings make sense, even the confusing ones.",
  "You're doing better than the voice in your head says.",
  "One gentle breath is enough to begin again.",
  "You are allowed to be a work in progress.",
  "Nothing about today has to be perfect for it to matter.",
  "You can be proud of yourself and still have more to do.",
  "Being kind to yourself is not the same as letting yourself off easy.",
]

const QUOTES = [
  "The quiet moments count as much as the loud ones.",
  "Healing rarely moves in a straight line — and that's alright.",
  "Noticing a feeling is the first act of taking care of it.",
  "A slower pace is still a pace forward.",
  "You don't need permission to feel what you feel.",
  "What you write down tonight, your future self may thank you for.",
  "Some days ask for effort. Others just ask for rest.",
  "You're allowed to outgrow versions of yourself without judging them.",
  "Comfort and growth can share the same day.",
  "Every entry you write is a small act of self-respect.",
]

function dayIndex(len) {
  const start = new Date(new Date().getFullYear(), 0, 0)
  const diff = new Date() - start
  const dayOfYear = Math.floor(diff / 86400000)
  return dayOfYear % len
}

function getGreeting() {
  const h = new Date().getHours()
  if (h < 5) return 'Still up'
  if (h < 12) return 'Good morning'
  if (h < 17) return 'Good afternoon'
  if (h < 21) return 'Good evening'
  return 'Good evening'
}

function computeStreak(entries) {
  if (!entries.length) return 0
  const days = [...new Set(entries.map(e => format(parseISO(e.date), 'yyyy-MM-dd')))]
    .sort((a, b) => new Date(b) - new Date(a))
  const today = new Date()
  let streak = 0
  let cursor = today
  // Allow the streak to still count if today has no entry yet, as long as yesterday does.
  if (differenceInCalendarDays(today, parseISO(days[0])) > 1) return 0
  for (const d of days) {
    const diff = differenceInCalendarDays(cursor, parseISO(d))
    if (diff === 0 || diff === 1) {
      streak += 1
      cursor = parseISO(d)
    } else {
      break
    }
  }
  return streak
}

const MOOD_TAPS = [
  { id: 'calm', emoji: '🌿', label: 'Calm' },
  { id: 'okay', emoji: '🙂', label: 'Okay' },
  { id: 'tired', emoji: '😮\u200d💨', label: 'Tired' },
  { id: 'anxious', emoji: '🌀', label: 'Anxious' },
  { id: 'low', emoji: '🌧️', label: 'Low' },
]

const MOOD_RESPONSES = {
  calm: "That's lovely to hear. Let this feeling take up space today.",
  okay: "Okay is a completely valid place to be. No need to perform more than that.",
  tired: "Your energy matters as much as your output. Be gentle with yourself.",
  anxious: "That's a lot to carry. A few slow breaths or a grounding exercise might help right now.",
  low: "Thank you for naming it. You don't have to push through this alone.",
}

function SkeletonBlock({ className }) {
  return <div className={`animate-pulse rounded-standard bg-surface ${className}`} />
}

function CardShell({ children, className = '' }) {
  return (
    <div className={`wellness-card rounded-[24px] p-5 bg-white/65 backdrop-blur-xl ${className}`}>
      {children}
    </div>
  )
}

export default function Dashboard() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pickedMood, setPickedMood] = useState(null)

  useEffect(() => {
    let mounted = true
    api.getEntries()
      .then(data => { if (mounted) setEntries(data) })
      .catch(e => { if (mounted) setError(e.message) })
      .finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  const affirmation = useMemo(() => AFFIRMATIONS[dayIndex(AFFIRMATIONS.length)], [])
  const quote = useMemo(() => QUOTES[dayIndex(QUOTES.length)], [])
  const streak = useMemo(() => computeStreak(entries), [entries])
  const latestWithInsight = useMemo(() => entries.find(e => e.summary), [entries])
  const firstName = user?.name?.split(' ')[0]

  const today = useTodayDayFrame()

  // Running focus session, if any (reads saved data only; no AI).
  const [focus, setFocus] = useState({ status: 'loading', session: null })
  useEffect(() => {
    let mounted = true
    futureYouApi.activeSession()
      .then(res => { if (mounted) setFocus({ status: 'ready', session: res?.session || null }) })
      .catch(() => { if (mounted) setFocus({ status: 'ready', session: null }) })
    return () => { mounted = false }
  }, [])
  const focusMinutesLeft = focus.session?.endsAt
    ? Math.max(0, Math.ceil((new Date(focus.session.endsAt).getTime() - Date.now()) / 60000))
    : null

  const [dismissOnboardingBanner, setDismissOnboardingBanner] = useState(
    localStorage.getItem('mm_dismiss_onboarding_banner') === 'true'
  )

  const showPersonalizationPrompt =
    !dismissOnboardingBanner &&
    (!user?.supportPreferences?.onboardingCompleted ||
      user?.supportPreferences?.futureSelfMessageStatus === 'remind_later')

  function handleDismissBanner() {
    setDismissOnboardingBanner(true)
    localStorage.setItem('mm_dismiss_onboarding_banner', 'true')
  }

  return (
    <div className={`sanctuary-dashboard max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 pb-16 ${pickedMood ? `sanctuary-dashboard--${pickedMood}` : ''}`}>
      {/* ── Personalization Setup Banner (Non-intrusive) ── */}
      {showPersonalizationPrompt && (
        <div className="mb-5 rounded-2xl p-4 bg-gradient-to-r from-primary/10 via-accent/10 to-primary/5 border border-primary/20 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 fade-up">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/20 flex items-center justify-center text-primary shrink-0">
              <Sparkles size={16} />
            </div>
            <div>
              <p className="text-xs font-bold text-text">
                {!user?.supportPreferences?.onboardingCompleted
                  ? 'Help MindMirror Understand You'
                  : 'Complete Your Future-Self Grounding Anchor'}
              </p>
              <p className="text-[11px] text-text-muted">
                {!user?.supportPreferences?.onboardingCompleted
                  ? 'Set your personal boundaries, sources of hope, and grounding preferences in 2 minutes.'
                  : 'Record a private message to yourself while feeling okay, to revisit during difficult days.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-end sm:self-center">
            <button
              onClick={() => navigate('/onboarding')}
              className="text-xs px-3.5 py-1.5 rounded-xl bg-primary text-white font-semibold shadow-sm hover:opacity-90 active:scale-95 transition-all shrink-0"
            >
              {!user?.supportPreferences?.onboardingCompleted ? 'Get Started' : 'Record Now'} &rarr;
            </button>
            <button
              onClick={handleDismissBanner}
              className="text-xs px-2 py-1.5 text-text-faint hover:text-text-muted"
              title="Dismiss"
            >
              Later
            </button>
          </div>
        </div>
      )}

      {/* ── Signature hero: greeting + daily affirmation ── */}
      <div className="dashboard-hero relative min-h-[330px] rounded-[30px] p-7 sm:p-10 mb-5 overflow-hidden fade-up shadow-[0_18px_45px_rgba(36,59,58,0.08)]">
        <div className="absolute -top-16 -right-16 w-64 h-64 rounded-full bg-primary/20 blur-[90px] animate-breathe pointer-events-none" />
        <div className="absolute -bottom-20 -left-10 w-56 h-56 rounded-full bg-accent/15 blur-[80px] animate-glow pointer-events-none" />
        <div className="relative max-w-lg pt-3 sm:pt-8">
          <p className="text-xs font-semibold tracking-wide text-primary mb-3">
            {t('dashboard.greeting', { time: t(`dashboard.${new Date().getHours() < 12 ? 'morningGreeting' : new Date().getHours() < 17 ? 'afternoonGreeting' : 'eveningGreeting'}`), name: firstName || 'friend' })} <span aria-hidden="true">🌿</span>
          </p>
          <h1 className="font-serif text-4xl sm:text-5xl text-text leading-[1.08] max-w-xl">
            {affirmation}
          </h1>
          <p className="text-sm text-text/60 mt-5 max-w-md leading-relaxed">"{quote}"</p>
        </div>
      </div>

      <div className="wellness-card flex flex-col sm:flex-row sm:items-center gap-4 justify-between rounded-[22px] p-4 sm:px-5 mb-5 bg-white/75">
        <div>
          <p className="text-sm font-semibold text-text">{t('journal.howAreYou')}</p>
          <p className="text-xs text-text/45 mt-1">{t('journal.placeholder', "What's weighing on you today? Write freely…")}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => navigate('/write/journal')} className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-full bg-primary/8 text-primary" aria-label="Write a journal entry"><NotebookPen size={15} /></button>
          <button onClick={() => navigate('/write/record')} className="hidden sm:inline-flex items-center justify-center w-9 h-9 rounded-full bg-primary/8 text-primary" aria-label="Record a video reflection"><Video size={15} /></button>
          <button onClick={() => navigate('/write/journal')} className="inline-flex items-center gap-2 rounded-full bg-primary text-white text-xs font-semibold px-5 py-3 hover:-translate-y-0.5 transition-transform">Start Journaling <ArrowRight size={14} /></button>
        </div>
      </div>

      {error && <p className="text-xs mb-4 text-red-400">{error}</p>}

      {/* ── Mood check-in + AI insight ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <CardShell>
          <p className="text-sm font-semibold text-text mb-3">A gentle check-in</p>
          {!pickedMood ? (
            <div className="flex flex-wrap gap-2">
              {MOOD_TAPS.map(m => (
                <button
                  key={m.id}
                  onClick={() => setPickedMood(m.id)}
                  aria-pressed={pickedMood === m.id}
                  className="mood-orb flex flex-col items-center gap-1.5 px-3.5 py-3 rounded-2xl bg-white/55 border border-white/70 hover:border-primary/30 hover:bg-primary/5 transition-all"
                >
                  <span className="text-xl leading-none">{m.emoji}</span>
                  <span className="text-[10px] text-text/60">{m.label}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="fade-up">
              <p className="text-sm text-text/80 leading-relaxed mb-3">{MOOD_RESPONSES[pickedMood]}</p>
              <div className="flex gap-2">
                <button onClick={() => navigate('/write/journal')} className="text-xs px-3.5 py-2 rounded-xl bg-primary text-white font-medium hover:opacity-90 transition-opacity">
                  Write more about it
                </button>
                <button onClick={() => setPickedMood(null)} className="text-xs px-3.5 py-2 rounded-xl border border-white/10 text-text/50 hover:text-text/80 transition-colors">
                  Check in again
                </button>
              </div>
            </div>
          )}
          <p className="text-[10px] text-text/30 mt-3">This quick check-in stays private to this moment — it isn't saved as a journal entry.</p>
        </CardShell>

        <CardShell>
          <div className="flex items-center gap-1.5 mb-3">
            <Sparkles size={13} className="text-primary" />
            <p className="text-sm font-semibold text-text">A little something to notice</p>
          </div>
          {loading ? (
            <div className="space-y-2">
              <SkeletonBlock className="h-3 w-full" />
              <SkeletonBlock className="h-3 w-4/5" />
            </div>
          ) : latestWithInsight ? (
            <>
              <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full mb-2" style={{ background: 'rgba(239,159,39,0.16)', color: 'var(--color-text)' }}>{t('home.aiWritten')}</span>
              <p className="text-sm text-text/80 leading-relaxed">{latestWithInsight.summary}</p>
              <p className="text-[10px] text-text/40 mt-3">From your reflection on {format(parseISO(latestWithInsight.date), 'MMM d')}</p>
            </>
          ) : (
            <p className="text-sm text-text/50 leading-relaxed">
              Write your first reflection and MindMirror will gently surface patterns and insights here.
            </p>
          )}
        </CardShell>
      </div>

      {/* ── Today's Daily Journal + Focus session / Future You ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
        <CardShell className="flex flex-col gap-3">
          <div className="flex items-center gap-1.5">
            <NotebookPen size={14} className="text-primary" />
            <h2 className="text-sm font-semibold text-text">{t('home.dailyTitle')}</h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm" role="status" aria-live="polite">
            {today.status === 'loading' && <span className="text-text/50">{t('write.dailyLoading')}</span>}
            {today.status === 'none' && <span className="text-text/80">{t('write.dailyNotStarted')}</span>}
            {today.status === 'error' && <span className="text-text/50">{t('write.dailyUnavailable')}</span>}
            {today.status === 'started' && (
              <>
                <span className="font-semibold text-text">{t('write.dailyProgress', { filled: today.filled, total: SECTIONS.length })}</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-primary/10 text-primary">{t('write.counted')}</span>
              </>
            )}
          </div>
          <Link to="/write/daily" className="mt-auto self-start inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-white text-xs font-semibold hover:opacity-90 transition-opacity">
            {today.status === 'started' ? t('write.dailyContinue') : t('write.dailyOpen')} <ArrowRight size={13} />
          </Link>
        </CardShell>

        <CardShell className="flex flex-col gap-3">
          {focus.session ? (
            <>
              <div className="flex items-center gap-1.5">
                <Timer size={14} className="text-primary" />
                <h2 className="text-sm font-semibold text-text">{t('home.focusTitle')}</h2>
              </div>
              <p className="text-sm text-text/80">
                {focus.session.goalLabel && <span className="font-semibold text-text">{focus.session.goalLabel} · </span>}
                {t('home.focusRunning', { min: focusMinutesLeft })}
              </p>
              <Link to="/future-you/session" className="mt-auto self-start inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary text-white text-xs font-semibold hover:opacity-90 transition-opacity">
                {t('home.focusOpen')} <ArrowRight size={13} />
              </Link>
            </>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <Compass size={14} className="text-primary" />
                <h2 className="text-sm font-semibold text-text">{t('home.futureYouTitle')}</h2>
              </div>
              <p className="text-sm text-text/70 leading-relaxed">{t('home.futureYouBody')}</p>
              <Link to="/future-you" className="mt-auto self-start inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/15 transition-colors">
                {t('home.futureYouOpen')} <ArrowRight size={13} />
              </Link>
            </>
          )}
        </CardShell>
      </div>

      {/* ── One Insights line: the stats row ── */}
      <CardShell className="flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
        <div className="flex items-center gap-1.5">
          <BarChart2 size={14} className="text-primary" />
          <h2 className="text-sm font-semibold text-text">{t('home.insightsTitle')}</h2>
        </div>
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Flame size={15} className="text-orange-400" aria-hidden="true" />
            <dt className="text-[11px] text-text/50 order-2">{t('dashboard.streak')}</dt>
            <dd className="font-semibold text-text order-1">{loading ? '—' : streak}</dd>
          </div>
          <div className="flex items-center gap-2">
            <BookOpen size={15} className="text-primary" aria-hidden="true" />
            <dt className="text-[11px] text-text/50 order-2">{t('dashboard.totalEntries')}</dt>
            <dd className="font-semibold text-text order-1">{loading ? '—' : entries.length}</dd>
          </div>
          <div className="flex items-center gap-2">
            <Feather size={15} className="text-accent" aria-hidden="true" />
            <dt className="text-[11px] text-text/50 order-2">Moments resolved</dt>
            <dd className="font-semibold text-text order-1">{loading || !entries.length ? '—' : entries.filter(e => e.resolved).length}</dd>
          </div>
        </dl>
        <Link to="/insights" className="self-start sm:self-center inline-flex items-center gap-1 min-h-[44px] text-xs font-semibold text-primary hover:opacity-80">
          {t('home.insightsOpen')} <ArrowRight size={13} />
        </Link>
      </CardShell>

      <p className="text-[11px] text-text/45 mt-4">
        {t('home.movedNote')}{' '}
        <Link to="/insights?view=month" className="underline text-primary">{t('home.movedCalendar')}</Link>
        {' · '}
        <Link to="/companion/tools" className="underline text-primary">{t('home.movedVideos')}</Link>
      </p>
    </div>
  )
}
