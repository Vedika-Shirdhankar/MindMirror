import { useState, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Sparkles, Search, Scale, Leaf, Cloud, HeartHandshake, Clock,
  Sprout, CheckCircle2, RefreshCw, Bookmark, Trash2, Edit3, X,
  AlertCircle, PhoneCall, Loader2, ShieldAlert, ArrowRight
} from 'lucide-react'
import * as api from '../lib/api.js'

const MODES = [
  {
    id: 'understand',
    label: 'Understand',
    icon: Search,
    purpose: "Help me understand why I'm thinking this.",
    accent: '#5b8a72',
    bg: 'rgba(91, 138, 114, 0.12)',
  },
  {
    id: 'reframe',
    label: 'Reframe',
    icon: Sparkles,
    purpose: 'Help me look at this differently.',
    accent: '#7f7ad8',
    bg: 'rgba(127, 122, 216, 0.12)',
  },
  {
    id: 'release',
    label: 'Release',
    icon: Leaf,
    purpose: 'Help me process something I cannot change.',
    accent: '#d9822b',
    bg: 'rgba(217, 130, 43, 0.12)',
  },
  {
    id: 'pause',
    label: 'Pause Space',
    icon: Cloud,
    purpose: 'No AI advice. Just put your thoughts somewhere quiet.',
    accent: '#64748b',
    bg: 'rgba(100, 116, 139, 0.12)',
  },
]

const EXAMPLE_THOUGHTS = [
  'I wasted my entire semester. I have ruined everything.',
  'Everyone is doing better than me.',
  'I failed one examination. My career is over.',
  "I feel like a failure because I didn't perform well.",
]

const PERSPECTIVE_META = [
  { key: 'understanding', label: 'Understanding', desc: 'Acknowledging what hurts without rushing to fix it', color: '#529672', bg: 'rgba(82, 150, 114, 0.10)' },
  { key: 'realityCheck', label: 'Reality check', desc: 'Separating one moment from your whole future', color: '#4f7cac', bg: 'rgba(79, 124, 172, 0.10)' },
  { key: 'compassion', label: 'Compassion', desc: 'Speaking to yourself with steadiness and care', color: '#d4637b', bg: 'rgba(212, 99, 123, 0.10)' },
  { key: 'newPerspective', label: 'New perspective', desc: 'A grounded, believable next lens', color: '#7f7ad8', bg: 'rgba(127, 122, 216, 0.10)' },
]

export default function ThoughtMirror() {
  const [activeTab, setActiveTab] = useState('studio') // 'studio' | 'evolution'
  const [mode, setMode] = useState('reframe')
  const [thought, setThought] = useState('')
  const [loading, setLoading] = useState(false)
  const [reframing, setReframing] = useState(false)
  const [error, setError] = useState('')

  // Safety mode state
  const [safetySupport, setSafetySupport] = useState(null)

  // Analysis results for Understand / Reframe
  const [analysis, setAnalysis] = useState(null)
  const [mlAnalysis, setMlAnalysis] = useState(null)
  const [resultTab, setResultTab] = useState('room') // 'room' | 'fact-fear' | 'detective' | 'deeper'

  // User selections & edits
  const [selectedPerspectiveKey, setSelectedPerspectiveKey] = useState('')
  const [selectedPerspectiveText, setSelectedPerspectiveText] = useState('')
  const [detectiveReflection, setDetectiveReflection] = useState('')

  // Friend perspective ("What would you tell someone else?")
  const [friendAdvice, setFriendAdvice] = useState('')
  const [friendInsight, setFriendInsight] = useState(null)
  const [friendLoading, setFriendLoading] = useState(false)

  // Future perspective (1 year from now)
  const [futureLetter, setFutureLetter] = useState('')

  // Regret Release mode state
  const [whatHappened, setWhatHappened] = useState('')
  const [holdingOnTo, setHoldingOnTo] = useState('')
  const [releaseGuidance, setReleaseGuidance] = useState(null)
  const [readyToRelease, setReadyToRelease] = useState(false)

  // Save & Evolution timeline state
  const [saving, setSaving] = useState(false)
  const [savedToast, setSavedToast] = useState('')
  const [evolution, setEvolution] = useState([])
  const [evolutionLoading, setEvolutionLoading] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editingText, setEditingText] = useState('')

  useEffect(() => {
    if (activeTab === 'evolution') {
      loadEvolution()
    }
  }, [activeTab])

  async function loadEvolution() {
    setEvolutionLoading(true)
    try {
      const data = await api.getThoughtEvolution()
      setEvolution(data.timeline || [])
    } catch (e) {
      setError(e.message || 'Could not load your thought timeline.')
    } finally {
      setEvolutionLoading(false)
    }
  }

  function resetWorkspace() {
    setAnalysis(null)
    setMlAnalysis(null)
    setSafetySupport(null)
    setSelectedPerspectiveKey('')
    setSelectedPerspectiveText('')
    setDetectiveReflection('')
    setFriendAdvice('')
    setFriendInsight(null)
    setFutureLetter('')
    setReleaseGuidance(null)
    setReadyToRelease(false)
    setSavedToast('')
    setError('')
  }

  async function handleAnalyze() {
    if (!thought.trim()) return
    setLoading(true)
    setError('')
    setSavedToast('')
    setSafetySupport(null)
    setAnalysis(null)
    setFriendInsight(null)

    try {
      const data = await api.analyzeThought({ thought: thought.trim(), mode, save: false })
      if (data.isSafetyMode) {
        setSafetySupport(data.support)
        setMlAnalysis(data.mlAnalysis || null)
        return
      }
      setAnalysis(data.analysis)
      setMlAnalysis(data.mlAnalysis || null)
      setResultTab('room')
      if (data.analysis?.perspectives?.newPerspective) {
        setSelectedPerspectiveKey('newPerspective')
        setSelectedPerspectiveText(data.analysis.perspectives.newPerspective)
      }
    } catch (e) {
      setError(e.message || 'Unable to explore this thought right now.')
    } finally {
      setLoading(false)
    }
  }

  async function handleDifferentAngles() {
    if (!thought.trim()) return
    setReframing(true)
    setError('')
    try {
      const data = await api.reframeThought({ thought: thought.trim(), mode })
      if (data.isSafetyMode) {
        setSafetySupport(data.support)
        setAnalysis(null)
        return
      }
      setAnalysis(prev => ({ ...(prev || {}), perspectives: data.perspectives }))
      setSelectedPerspectiveKey('')
      setSelectedPerspectiveText('')
    } catch (e) {
      setError(e.message || 'Could not generate fresh angles.')
    } finally {
      setReframing(false)
    }
  }

  async function handleFriendReflect() {
    if (!thought.trim() || !friendAdvice.trim()) return
    setFriendLoading(true)
    setError('')
    try {
      const data = await api.reflectThought({
        thought: thought.trim(),
        type: 'friend',
        userResponse: friendAdvice.trim(),
      })
      if (data.isSafetyMode) {
        setSafetySupport(data.support)
        return
      }
      setFriendInsight(data.reflection)
    } catch (e) {
      setError(e.message || 'Could not reflect on your response.')
    } finally {
      setFriendLoading(false)
    }
  }

  async function handleRegretRelease() {
    if (!whatHappened.trim()) return
    setLoading(true)
    setError('')
    setSavedToast('')
    setSafetySupport(null)
    setReleaseGuidance(null)

    try {
      const data = await api.releaseRegret({
        whatHappened: whatHappened.trim(),
        holdingOnTo: holdingOnTo.trim(),
      })
      if (data.isSafetyMode) {
        setSafetySupport(data.support)
        return
      }
      setReleaseGuidance(data.guidance)
    } catch (e) {
      setError(e.message || 'Unable to guide regret release right now.')
    } finally {
      setLoading(false)
    }
  }

  async function handleSaveThought(customOverride = {}) {
    const rawThought =
      mode === 'release'
        ? (customOverride.originalThought || whatHappened.trim() || thought.trim())
        : (customOverride.originalThought || thought.trim())

    if (!rawThought) return
    setSaving(true)
    setError('')
    try {
      const payload = {
        mode,
        originalThought: rawThought,
        perspectives: analysis?.perspectives || {},
        selectedPerspectiveKey: selectedPerspectiveKey || (selectedPerspectiveText ? 'custom' : ''),
        selectedPerspectiveText: selectedPerspectiveText.trim(),
        thoughtDetective: analysis?.thoughtDetective
          ? { ...analysis.thoughtDetective, userReflection: detectiveReflection.trim() }
          : {},
        factVsFear: analysis?.factVsFear || {},
        friendPerspective: friendAdvice.trim()
          ? {
              prompt: 'Imagine your closest friend came to you and said exactly this. What would you tell them?',
              userAdviceToFriend: friendAdvice.trim(),
              contrastInsight: friendInsight?.insight || '',
            }
          : {},
        regretRelease: releaseGuidance
          ? {
              whatHappened: whatHappened.trim(),
              holdingOnTo: holdingOnTo.trim(),
              canChange: releaseGuidance.canChange || [],
              canLearn: releaseGuidance.canLearn || [],
              outsideControl: releaseGuidance.outsideControl || [],
              releaseQuestion: releaseGuidance.releaseQuestion || '',
              readyToRelease,
            }
          : {},
        futurePerspective: futureLetter.trim()
          ? {
              oneYearPrompt: analysis?.oneYearQuestion || 'Imagine yourself one year from now.',
              futureSelfLetter: futureLetter.trim(),
            }
          : {},
        ml_analysis: mlAnalysis || {},
      }

      await api.saveThoughtEntry(payload)
      setSavedToast('Saved to My Thought Evolution. You can edit or delete it anytime.')
    } catch (e) {
      setError(e.message || 'Could not save this reflection.')
    } finally {
      setSaving(false)
    }
  }

  async function handleSavePauseNote() {
    if (!thought.trim()) return
    setSaving(true)
    setError('')
    try {
      await api.analyzeThought({ thought: thought.trim(), mode: 'pause', save: true })
      setSavedToast('Quietly saved in your Pause Space history.')
    } catch (e) {
      setError(e.message || 'Could not save Pause Space note.')
    } finally {
      setSaving(false)
    }
  }

  async function handleUpdateSaved(id) {
    if (!editingText.trim()) return
    try {
      await api.updateThoughtEntry(id, {
        selectedPerspectiveKey: 'custom',
        selectedPerspectiveText: editingText.trim(),
      })
      setEditingId(null)
      setEditingText('')
      await loadEvolution()
    } catch (e) {
      setError(e.message || 'Could not update saved thought.')
    }
  }

  async function handleDeleteSaved(id) {
    try {
      await api.deleteThoughtEntry(id)
      setEvolution(prev =>
        prev
          .map(group => ({
            ...group,
            items: group.items.filter(item => item._id !== id),
          }))
          .filter(group => group.items.length > 0)
      )
    } catch (e) {
      setError(e.message || 'Could not delete saved thought.')
    }
  }

  const activeModeObj = MODES.find(m => m.id === mode) || MODES[1]

  return (
    <div className="min-h-screen px-4 py-8 sm:px-8 lg:px-12">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Header */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary mb-2">
              <Sparkles size={13} />
              MindMirror — ThoughtMirror
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-text">
              Understand, challenge &amp; transform your thoughts
            </h1>
            <p className="mt-1 text-sm text-text/65">
              Move gently from <em>“This is all I can think about”</em> to <em>“Maybe there is another way to understand this.”</em>
            </p>
          </div>

          <div className="inline-flex rounded-2xl border border-black/10 bg-white/70 p-1 backdrop-blur-md self-start">
            <button
              onClick={() => setActiveTab('studio')}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                activeTab === 'studio'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text/70 hover:text-text'
              }`}
            >
              Mirror Studio
            </button>
            <button
              onClick={() => setActiveTab('evolution')}
              className={`flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
                activeTab === 'evolution'
                  ? 'bg-primary text-white shadow-sm'
                  : 'text-text/70 hover:text-text'
              }`}
            >
              <Sprout size={14} />
              My Thought Evolution
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center justify-between rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 text-xs text-red-700">
            <div className="flex items-center gap-2">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
            <button onClick={() => setError('')} className="p-1 hover:opacity-70"><X size={14} /></button>
          </div>
        )}

        {savedToast && (
          <div className="flex items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-xs text-emerald-800">
            <div className="flex items-center gap-2">
              <CheckCircle2 size={15} />
              <span>{savedToast}</span>
            </div>
            <button
              onClick={() => setActiveTab('evolution')}
              className="font-semibold underline hover:opacity-80"
            >
              View Timeline →
            </button>
          </div>
        )}

        {/* STUDIO VIEW */}
        {activeTab === 'studio' && (
          <div className="space-y-6">
            {/* Mode Selector (Understand / Reframe / Release / Pause Space) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {MODES.map(m => {
                const Icon = m.icon
                const isSelected = mode === m.id
                return (
                  <button
                    key={m.id}
                    onClick={() => {
                      setMode(m.id)
                      resetWorkspace()
                    }}
                    className={`rounded-2xl border p-4 text-left transition-all duration-200 ${
                      isSelected
                        ? 'border-primary/40 bg-white/95 shadow-md ring-2 ring-primary/15'
                        : 'border-black/10 bg-white/55 hover:bg-white/80'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 mb-1.5">
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-xl"
                        style={{ background: m.bg, color: m.accent }}
                      >
                        <Icon size={15} />
                      </span>
                      <span className="text-sm font-bold text-text">{m.label}</span>
                    </div>
                    <p className="text-xs leading-relaxed text-text/65">{m.purpose}</p>
                  </button>
                )
              })}
            </div>

            {/* PAUSE SPACE (Zero AI Advice) */}
            {mode === 'pause' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-3xl border border-slate-200/80 bg-white/75 p-6 shadow-sm backdrop-blur-xl space-y-4"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-lg font-bold text-text flex items-center gap-2">
                      <Cloud size={18} className="text-slate-500" />
                      The Pause Space
                    </h2>
                    <p className="text-xs text-text/60 mt-0.5">
                      Sometimes you don&apos;t want AI advice or reframing. Set the thought down here and take a slow breath.
                    </p>
                  </div>
                </div>

                <textarea
                  value={thought}
                  onChange={e => setThought(e.target.value)}
                  rows={5}
                  placeholder="Write whatever is weighing on you right now. Nothing will be analyzed or judged…"
                  className="w-full rounded-2xl border border-black/10 bg-white/80 p-4 text-sm leading-relaxed text-text outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-[11px] text-text/55">
                    Private by default — nothing is stored unless you click Save.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                        setThought('')
                        setSavedToast('')
                      }}
                      disabled={!thought.trim()}
                      className="rounded-xl border border-black/10 bg-white px-4 py-2 text-xs font-semibold text-text/70 hover:bg-black/5 disabled:opacity-40"
                    >
                      Let it go &amp; clear
                    </button>
                    <button
                      onClick={handleSavePauseNote}
                      disabled={!thought.trim() || saving}
                      className="flex items-center gap-1.5 rounded-xl bg-slate-700 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
                    >
                      {saving ? <Loader2 size={13} className="animate-spin" /> : <Bookmark size={13} />}
                      Save quietly
                    </button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* REGRET RELEASE MODE */}
            {mode === 'release' && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="rounded-3xl border border-amber-200/60 bg-white/80 p-6 shadow-sm backdrop-blur-xl space-y-5"
              >
                <div>
                  <h2 className="text-lg font-bold text-text flex items-center gap-2">
                    <Leaf size={18} className="text-amber-600" />
                    The Regret Release
                  </h2>
                  <p className="text-xs text-text/65 mt-0.5">
                    A quiet space for thoughts about past events—separating what can still change from what you can set down.
                  </p>
                </div>

                <div className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-text/60 mb-1.5">
                      1. What happened?
                    </label>
                    <textarea
                      value={whatHappened}
                      onChange={e => setWhatHappened(e.target.value)}
                      rows={3}
                      placeholder="Describe the past situation briefly (e.g., 'I froze during my exam and left two questions blank')…"
                      className="w-full rounded-2xl border border-black/10 bg-white p-3.5 text-sm text-text outline-none focus:border-amber-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-text/60 mb-1.5">
                      2. What am I still holding on to?
                    </label>
                    <textarea
                      value={holdingOnTo}
                      onChange={e => setHoldingOnTo(e.target.value)}
                      rows={2}
                      placeholder="What keeps replaying or hurting (e.g., 'I keep blaming myself for not preparing better')…"
                      className="w-full rounded-2xl border border-black/10 bg-white p-3.5 text-sm text-text outline-none focus:border-amber-400"
                    />
                  </div>

                  <button
                    onClick={handleRegretRelease}
                    disabled={!whatHappened.trim() || loading}
                    className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:opacity-40"
                  >
                    {loading ? <Loader2 size={15} className="animate-spin" /> : <Leaf size={15} />}
                    What can I take forward?
                  </button>
                </div>

                {releaseGuidance && (
                  <div className="space-y-4 border-t border-black/10 pt-5">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 mb-2">
                          What can still be changed
                        </p>
                        <ul className="space-y-1.5 text-xs text-text/80 list-disc pl-4">
                          {releaseGuidance.canChange?.map((item, i) => <li key={i}>{item}</li>)}
                        </ul>
                      </div>
                      <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 mb-2">
                          What can be learned
                        </p>
                        <ul className="space-y-1.5 text-xs text-text/80 list-disc pl-4">
                          {releaseGuidance.canLearn?.map((item, i) => <li key={i}>{item}</li>)}
                        </ul>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 mb-2">
                          Outside your control
                        </p>
                        <ul className="space-y-1.5 text-xs text-text/80 list-disc pl-4">
                          {releaseGuidance.outsideControl?.map((item, i) => <li key={i}>{item}</li>)}
                        </ul>
                      </div>
                    </div>

                    <div className="rounded-2xl border border-amber-200/80 bg-amber-50/70 p-4 space-y-3">
                      <p className="text-sm font-semibold text-text">
                        “{releaseGuidance.releaseQuestion}”
                      </p>
                      <p className="text-xs text-text/70">{releaseGuidance.gentleClosing}</p>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-text cursor-pointer">
                          <input
                            type="checkbox"
                            checked={readyToRelease}
                            onChange={e => setReadyToRelease(e.target.checked)}
                            className="h-4 w-4 rounded border-amber-400 text-amber-600"
                          />
                          I&apos;m ready to stop revisiting this today
                        </label>

                        <button
                          onClick={() => handleSaveThought({ originalThought: whatHappened.trim() })}
                          disabled={saving}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
                        >
                          {saving ? <Loader2 size={13} className="animate-spin" /> : <Bookmark size={13} />}
                          Save Reflection
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </motion.div>
            )}

            {/* UNDERSTAND & REFRAME MODES */}
            {(mode === 'understand' || mode === 'reframe') && (
              <div className="space-y-6">
                <div className="rounded-3xl border border-black/10 bg-white/80 p-6 shadow-sm backdrop-blur-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase tracking-wider text-text/60">
                      What thought is looping right now?
                    </label>
                    <span
                      className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{ background: activeModeObj.bg, color: activeModeObj.accent }}
                    >
                      {activeModeObj.label} Mode
                    </span>
                  </div>

                  <textarea
                    value={thought}
                    onChange={e => setThought(e.target.value)}
                    rows={3}
                    placeholder='e.g. "I wasted my entire semester. I have ruined everything."'
                    className="w-full rounded-2xl border border-black/10 bg-white p-4 text-sm leading-relaxed text-text outline-none focus:border-primary/40 focus:ring-2 focus:ring-primary/10"
                  />

                  <div className="flex flex-wrap gap-2">
                    {EXAMPLE_THOUGHTS.map(ex => (
                      <button
                        key={ex}
                        onClick={() => setThought(ex)}
                        className="rounded-full border border-black/10 bg-white/70 px-3 py-1 text-[11px] text-text/70 hover:border-primary/30 hover:text-text transition"
                      >
                        {ex}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <span className="text-[11px] text-text/55">
                      ThoughtMirror offers perspectives—never forced positivity or diagnoses.
                    </span>
                    <button
                      onClick={handleAnalyze}
                      disabled={!thought.trim() || loading}
                      className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-90 disabled:opacity-40"
                    >
                      {loading ? (
                        <>
                          <Loader2 size={15} className="animate-spin" />
                          Exploring perspectives…
                        </>
                      ) : (
                        <>
                          Help Me See This Differently
                          <ArrowRight size={15} />
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* CRISIS SAFETY MODE BANNER */}
                {safetySupport && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-3xl border border-rose-200 bg-rose-50/95 p-6 space-y-4 shadow-sm"
                  >
                    <div className="flex items-start gap-3">
                      <ShieldAlert size={22} className="text-rose-600 shrink-0 mt-0.5" />
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-rose-900">
                          You don&apos;t have to carry this alone
                        </h3>
                        <p className="text-sm text-rose-800/90 leading-relaxed">
                          {safetySupport.gentleNote || safetySupport.message}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      {safetySupport.resources?.map((r, i) => (
                        <div key={i} className="rounded-2xl border border-rose-200 bg-white p-3.5">
                          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-900">
                            <PhoneCall size={13} className="text-rose-600" />
                            {r.name}
                          </div>
                          <p className="text-sm font-bold text-rose-700 mt-1">{r.contact}</p>
                          <p className="text-[11px] text-rose-900/60">{r.hours}</p>
                        </div>
                      ))}
                    </div>

                    {safetySupport.groundingMessage?.text && (
                      <div className="rounded-2xl border border-rose-200 bg-white/80 p-4">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700 mb-1">
                          A note from your past self
                        </p>
                        <p className="text-sm italic text-text/85">
                          “{safetySupport.groundingMessage.text}”
                        </p>
                      </div>
                    )}
                  </motion.div>
                )}

                {/* ANALYSIS WORKSPACE */}
                {analysis && !safetySupport && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-5"
                  >
                    {/* Workspace Sub-Navigation */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap gap-2">
                        {[
                          { id: 'room', label: 'Transformation Room', icon: Sparkles },
                          { id: 'fact-fear', label: 'Fact vs Fear', icon: Scale },
                          { id: 'detective', label: 'Thought Detective', icon: Search },
                          { id: 'deeper', label: 'Friend & Future Mirror', icon: HeartHandshake },
                        ].map(tab => {
                          const Icon = tab.icon
                          return (
                            <button
                              key={tab.id}
                              onClick={() => setResultTab(tab.id)}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                                resultTab === tab.id
                                  ? 'border-primary/40 bg-primary/10 text-primary'
                                  : 'border-black/10 bg-white/70 text-text/70 hover:bg-white'
                              }`}
                            >
                              <Icon size={13} />
                              {tab.label}
                            </button>
                          )
                        })}
                      </div>

                      {mlAnalysis?.label && (
                        <span className="rounded-full border border-black/10 bg-white/70 px-3 py-1 text-[11px] text-text/65">
                          Language pattern signal: <strong>{mlAnalysis.label}</strong> ({Math.round((mlAnalysis.confidence || 0) * 100)}%)
                        </span>
                      )}
                    </div>

                    {/* TAB 1: THOUGHT TRANSFORMATION ROOM */}
                    {resultTab === 'room' && (
                      <div className="rounded-3xl border border-black/10 bg-white/80 p-6 shadow-sm space-y-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="text-base font-bold text-text">
                              The Thought Transformation Room
                            </h3>
                            <p className="text-xs text-text/60">
                              Choose the perspective that feels truest—or edit it into your own words.
                            </p>
                          </div>
                          <button
                            onClick={handleDifferentAngles}
                            disabled={reframing}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-black/10 bg-white px-3 py-1.5 text-xs font-semibold text-text/75 hover:bg-black/5 disabled:opacity-40"
                          >
                            <RefreshCw size={12} className={reframing ? 'animate-spin' : ''} />
                            Try different angles
                          </button>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {PERSPECTIVE_META.map(item => {
                            const text = analysis.perspectives?.[item.key] || ''
                            const active = selectedPerspectiveKey === item.key
                            return (
                              <button
                                key={item.key}
                                onClick={() => {
                                  setSelectedPerspectiveKey(item.key)
                                  setSelectedPerspectiveText(text)
                                }}
                                className={`rounded-2xl border p-4 text-left transition-all ${
                                  active
                                    ? 'border-primary ring-2 ring-primary/20 shadow-sm'
                                    : 'border-black/10 hover:border-black/20'
                                }`}
                                style={{ background: item.bg }}
                              >
                                <div className="flex items-center justify-between mb-1.5">
                                  <span
                                    className="text-xs font-bold uppercase tracking-wider"
                                    style={{ color: item.color }}
                                  >
                                    {item.label}
                                  </span>
                                  {active && <CheckCircle2 size={15} className="text-primary" />}
                                </div>
                                <p className="text-sm leading-relaxed text-text">{text}</p>
                                <p className="mt-2 text-[11px] text-text/50">{item.desc}</p>
                              </button>
                            )
                          })}
                        </div>

                        {/* User review & edit */}
                        <div className="rounded-2xl border border-black/10 bg-white/90 p-4 space-y-2">
                          <label className="block text-xs font-bold text-text/70">
                            Your chosen or edited perspective (optional):
                          </label>
                          <textarea
                            value={selectedPerspectiveText}
                            onChange={e => {
                              setSelectedPerspectiveText(e.target.value)
                              if (!selectedPerspectiveKey) setSelectedPerspectiveKey('custom')
                            }}
                            rows={2}
                            placeholder="Edit any perspective above so it sounds genuinely like you…"
                            className="w-full rounded-xl border border-black/10 bg-white p-3 text-sm text-text outline-none focus:border-primary/40"
                          />
                        </div>
                      </div>
                    )}

                    {/* TAB 2: FACT VS FEAR */}
                    {resultTab === 'fact-fear' && (
                      <div className="rounded-3xl border border-black/10 bg-white/80 p-6 shadow-sm space-y-4">
                        <div>
                          <h3 className="text-base font-bold text-text flex items-center gap-2">
                            <Scale size={17} className="text-primary" />
                            Fact vs Fear
                          </h3>
                          <p className="text-xs text-text/60">
                            Separating what is observably true right now from what fear is predicting.
                          </p>
                        </div>

                        <div className="overflow-hidden rounded-2xl border border-black/10">
                          <div className="grid grid-cols-2 bg-black/[0.03] border-b border-black/10 text-xs font-bold uppercase tracking-wider">
                            <div className="px-4 py-2.5 text-emerald-700">Fact (Grounded)</div>
                            <div className="px-4 py-2.5 text-rose-700 border-l border-black/10">Fear (Catastrophic Leap)</div>
                          </div>
                          {analysis.factVsFear?.pairs?.map((pair, idx) => (
                            <div
                              key={idx}
                              className="grid grid-cols-1 sm:grid-cols-2 border-b last:border-b-0 border-black/10 text-sm"
                            >
                              <div className="px-4 py-3 text-text/85 bg-emerald-50/30">{pair.fact}</div>
                              <div className="px-4 py-3 text-text/85 bg-rose-50/30 sm:border-l border-black/10">
                                {pair.fear}
                              </div>
                            </div>
                          ))}
                        </div>

                        {analysis.factVsFear?.balancedInterpretation && (
                          <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4">
                            <p className="text-[11px] font-bold uppercase tracking-wider text-primary mb-1">
                              Balanced Interpretation
                            </p>
                            <p className="text-sm leading-relaxed text-text">
                              {analysis.factVsFear.balancedInterpretation}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {/* TAB 3: THOUGHT DETECTIVE */}
                    {resultTab === 'detective' && (
                      <div className="rounded-3xl border border-black/10 bg-white/80 p-6 shadow-sm space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-base font-bold text-text flex items-center gap-2">
                              <Search size={17} className="text-primary" />
                              The Thought Detective
                            </h3>
                            <p className="text-xs text-text/60">
                              Exploring what might be underneath this thought.
                            </p>
                          </div>
                          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-medium text-amber-800">
                            Possible patterns — not a diagnosis
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {analysis.thoughtDetective?.patterns?.map((pattern, i) => (
                            <span
                              key={i}
                              className="rounded-full border border-primary/25 bg-primary/10 px-3.5 py-1.5 text-xs font-semibold text-primary"
                            >
                              {pattern}
                            </span>
                          ))}
                        </div>

                        {analysis.thoughtDetective?.reflectiveQuestion && (
                          <div className="rounded-2xl border border-black/10 bg-white p-4 space-y-3">
                            <p className="text-sm font-semibold text-text">
                              “{analysis.thoughtDetective.reflectiveQuestion}”
                            </p>
                            <textarea
                              value={detectiveReflection}
                              onChange={e => setDetectiveReflection(e.target.value)}
                              rows={2}
                              placeholder="Reflect on this question in your own words (optional)…"
                              className="w-full rounded-xl border border-black/10 bg-white p-3 text-sm text-text outline-none focus:border-primary/40"
                            />
                          </div>
                        )}

                        <p className="text-[11px] text-text/55">
                          {analysis.thoughtDetective?.disclaimer}
                        </p>
                      </div>
                    )}

                    {/* TAB 4: WHAT WOULD YOU TELL A FRIEND & FUTURE PERSPECTIVE */}
                    {resultTab === 'deeper' && (
                      <div className="space-y-4">
                        {/* What Would You Tell Someone Else? */}
                        <div className="rounded-3xl border border-black/10 bg-white/80 p-6 shadow-sm space-y-3">
                          <h3 className="text-base font-bold text-text flex items-center gap-2">
                            <HeartHandshake size={17} className="text-rose-500" />
                            What Would You Tell Someone Else?
                          </h3>
                          <p className="text-sm text-text/80">
                            “Imagine your closest friend came to you and said exactly this. What would you tell them?”
                          </p>
                          <textarea
                            value={friendAdvice}
                            onChange={e => setFriendAdvice(e.target.value)}
                            rows={3}
                            placeholder="Write what you would tell your friend…"
                            className="w-full rounded-2xl border border-black/10 bg-white p-3.5 text-sm text-text outline-none focus:border-primary/40"
                          />
                          <button
                            onClick={handleFriendReflect}
                            disabled={!friendAdvice.trim() || friendLoading}
                            className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-40"
                          >
                            {friendLoading ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} />}
                            Compare how I treat myself vs. others
                          </button>

                          {friendInsight && (
                            <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 space-y-1.5">
                              <p className="text-sm text-text/90 leading-relaxed">{friendInsight.insight}</p>
                              <p className="text-xs font-bold text-rose-700">
                                {friendInsight.takeaway || 'Give yourself the same understanding you give others.'}
                              </p>
                            </div>
                          )}
                        </div>

                        {/* The Future Perspective */}
                        <div className="rounded-3xl border border-black/10 bg-white/80 p-6 shadow-sm space-y-3">
                          <h3 className="text-base font-bold text-text flex items-center gap-2">
                            <Clock size={17} className="text-indigo-500" />
                            The Future Perspective (1 Year From Now)
                          </h3>
                          <p className="text-sm text-text/80">
                            “{analysis.oneYearQuestion || 'Imagine yourself one year from now. How might you look back at this situation?'}”
                          </p>
                          <textarea
                            value={futureLetter}
                            onChange={e => setFutureLetter(e.target.value)}
                            rows={3}
                            placeholder="Write a brief note from your future self one year from today (optional)…"
                            className="w-full rounded-2xl border border-black/10 bg-white p-3.5 text-sm text-text outline-none focus:border-primary/40"
                          />
                        </div>
                      </div>
                    )}

                    {/* OPT-IN SAVE & CONTROL BAR */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-black/10 bg-white/75 px-5 py-3.5">
                      <span className="text-xs text-text/60">
                        Optional saving: keep this shift in <strong>My Thought Evolution</strong>, or discard it.
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={resetWorkspace}
                          className="rounded-xl border border-black/10 bg-white px-3.5 py-2 text-xs font-semibold text-text/70 hover:bg-black/5"
                        >
                          Discard
                        </button>
                        <button
                          onClick={() => handleSaveThought()}
                          disabled={saving}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-40"
                        >
                          {saving ? <Loader2 size={13} className="animate-spin" /> : <Bookmark size={13} />}
                          Save to My Thought Evolution
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </div>
            )}
          </div>
        )}

        {/* MY THOUGHT EVOLUTION TIMELINE */}
        {activeTab === 'evolution' && (
          <div className="space-y-5">
            <div className="rounded-3xl border border-black/10 bg-white/80 p-6 shadow-sm">
              <h2 className="text-lg font-bold text-text flex items-center gap-2">
                <Sprout size={18} className="text-emerald-600" />
                My Thought Evolution
              </h2>
              <p className="text-xs text-text/65 mt-1">
                Notice how your perspective shifts over time—not to measure happiness, but to witness how your inner voice grows steadier.
              </p>
            </div>

            {evolutionLoading ? (
              <div className="flex items-center justify-center py-12 text-sm text-text/60 gap-2">
                <Loader2 size={16} className="animate-spin" />
                Loading your timeline…
              </div>
            ) : evolution.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-black/15 bg-white/50 p-10 text-center space-y-3">
                <p className="text-sm font-medium text-text/75">
                  No saved thought shifts yet.
                </p>
                <p className="text-xs text-text/55">
                  Explore a thought in Mirror Studio and choose <strong>Save to My Thought Evolution</strong> whenever a perspective resonates.
                </p>
                <button
                  onClick={() => setActiveTab('studio')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-white"
                >
                  Open Mirror Studio
                </button>
              </div>
            ) : (
              <div className="space-y-6">
                {evolution.map(group => (
                  <div key={group.monthKey} className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-widest text-primary px-1">
                      {group.monthLabel}
                    </h3>

                    <div className="space-y-3 border-l-2 border-primary/25 pl-4 ml-2">
                      {group.items.map(item => (
                        <div
                          key={item._id}
                          className="rounded-2xl border border-black/10 bg-white/85 p-4 shadow-sm space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-primary">
                                {item.mode}
                              </span>
                              <span className="text-[11px] text-text/50">
                                {new Date(item.date).toLocaleDateString('en-US', {
                                  month: 'short',
                                  day: 'numeric',
                                  year: 'numeric',
                                })}
                              </span>
                              {item.readyToRelease && (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                  Released
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => {
                                  setEditingId(item._id)
                                  setEditingText(item.reframedThought || item.originalThought)
                                }}
                                className="p-1.5 rounded-lg text-text/50 hover:bg-black/5 hover:text-text"
                                title="Edit perspective"
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                onClick={() => handleDeleteSaved(item._id)}
                                className="p-1.5 rounded-lg text-text/50 hover:bg-red-50 hover:text-red-600"
                                title="Delete reflection"
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>

                          <div>
                            <p className="text-[11px] font-bold uppercase tracking-wider text-text/45">
                              Original
                            </p>
                            <p className="text-sm text-text/80">“{item.originalThought}”</p>
                          </div>

                          {editingId === item._id ? (
                            <div className="space-y-2 pt-1">
                              <textarea
                                value={editingText}
                                onChange={e => setEditingText(e.target.value)}
                                rows={2}
                                className="w-full rounded-xl border border-primary/30 bg-white p-2.5 text-sm text-text outline-none"
                              />
                              <div className="flex gap-2">
                                <button
                                  onClick={() => handleUpdateSaved(item._id)}
                                  className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-white"
                                >
                                  Save edit
                                </button>
                                <button
                                  onClick={() => setEditingId(null)}
                                  className="rounded-lg border border-black/10 px-3 py-1 text-xs text-text/70"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : item.reframedThought ? (
                            <div className="rounded-xl bg-primary/5 border border-primary/15 p-3">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-primary mb-0.5">
                                Reframed Perspective
                              </p>
                              <p className="text-sm font-medium text-text">“{item.reframedThought}”</p>
                            </div>
                          ) : null}

                          {item.reflectionNote && (
                            <p className="text-xs italic text-text/65">
                              Reflection: {item.reflectionNote}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
