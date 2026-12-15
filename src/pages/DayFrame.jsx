// src/pages/DayFrame.jsx — DayFrame: handwritten daily journal
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { PenLine, Tablet, Camera, FileDown, Settings2, Plus, Calendar, ArrowLeft, Clock3 } from 'lucide-react'
import '@fontsource/fraunces/400.css'
import '@fontsource/fraunces/600.css'
import * as api from '../lib/api.js'
import SafetyModeModal from '../components/SafetyModeModal.jsx'
import HandwritingCanvas, { clearTabletDraft } from '../dayframe/components/HandwritingCanvas.jsx'
import PaperUpload from '../dayframe/components/PaperUpload.jsx'
import VerificationScreen from '../dayframe/components/VerificationScreen.jsx'
import EntryDetail from '../dayframe/components/EntryDetail.jsx'
import {
  DayFrameCalendar, InsightsPanel, SearchPanel, MemoryCard, ConsentDialog, SettingsDialog, TemplateDialog,
} from '../dayframe/components/HomeSections.jsx'
import { Button, Card, Modal, SectionTitle, Spinner, formatJournalDate } from '../dayframe/components/ui.jsx'
import { localTodayIso } from '../dayframe/template.js'

function ActionTile({ icon: Icon, title, desc, onClick, accent }) {
  return (
    <button onClick={onClick} className="text-left group">
      <Card className="p-5 h-full transition-all group-hover:-translate-y-0.5 group-hover:shadow-xl">
        <div className="w-11 h-11 rounded-2xl flex items-center justify-center mb-4" style={{ background: accent, color: '#fff' }}><Icon size={20} /></div>
        <div className="font-serif text-lg mb-1" style={{ color: 'var(--color-text)' }}>{title}</div>
        <div className="text-sm leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>{desc}</div>
      </Card>
    </button>
  )
}

function DateField({ value, onChange }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm" style={{ color: 'var(--color-text-muted)' }}>
      <Calendar size={15} style={{ color: 'var(--color-primary)' }} /> Journal date
      <input type="date" value={value} max={localTodayIso()} onChange={(e) => onChange(e.target.value)}
        className="px-3 py-1.5 rounded-xl text-sm" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.1))', color: 'var(--color-text)' }} />
    </label>
  )
}

export default function DayFrame() {
  const [params, setParams] = useSearchParams()
  const [view, setView] = useState('home') // home | tablet | upload | working | verify | entry
  const [workingLabel, setWorkingLabel] = useState('')
  const [entry, setEntry] = useState(null)
  const [entries, setEntries] = useState([])
  const [loadingList, setLoadingList] = useState(true)
  const [settings, setSettings] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [chooser, setChooser] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [consentFor, setConsentFor] = useState(null) // entry awaiting consent decision
  const [support, setSupport] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [newDate, setNewDate] = useState(localTodayIso())
  const [dateTouched, setDateTouched] = useState(false)

  const refresh = useCallback(() => {
    setLoadingList(true)
    api.getDayFrameEntries({ limit: 60 })
      .then((r) => setEntries(r.entries || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoadingList(false))
    setRefreshKey((k) => k + 1)
  }, [])

  useEffect(() => { refresh() }, [refresh])
  useEffect(() => { api.getDayFrameSettings().then(setSettings).catch(() => {}) }, [])

  const goHome = useCallback(() => {
    setView('home'); setEntry(null); setError(''); setNotice(''); setParams({}, { replace: true }); window.scrollTo({ top: 0 })
  }, [setParams])

  const openEntry = useCallback(async (id, { edit = false } = {}) => {
    setError(''); setNotice(''); setView('working'); setWorkingLabel('Opening your page…')
    try {
      const { entry: e } = await api.getDayFrameEntry(id)
      setEntry(e)
      setView(edit || !e.userVerified ? 'verify' : 'entry')
      setParams({ entry: id }, { replace: true })
      window.scrollTo({ top: 0 })
    } catch (err) {
      setError(err.message); setView('home')
    }
  }, [setParams])

  // Deep links: /dayframe?entry=<id>  and  /dayframe?new=tablet|upload
  useEffect(() => {
    const id = params.get('entry')
    const nw = params.get('new')
    if (id && (!entry || entry._id !== id)) openEntry(id)
    else if (nw === 'tablet' || nw === 'upload') { setView(nw); setParams({}, { replace: true }) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const startNew = (kind) => {
    setChooser(false); setError(''); setNotice(''); setNewDate(localTodayIso()); setDateTouched(false); setView(kind); window.scrollTo({ top: 0 })
  }

  async function runExtraction(target, acknowledge) {
    setNotice(''); setError('');
    setView('working'); setWorkingLabel('Reading your handwriting… this usually takes 10–30 seconds.')
    try {
      const { entry: e } = await api.extractDayFrameEntry(target._id, acknowledge)
      if (acknowledge) setSettings((s) => (s ? { ...s, aiConsent: { ...s.aiConsent, dayFrameExtraction: true } } : s))
      setEntry(e); setView('verify'); setParams({ entry: e._id }, { replace: true })
    } catch (err) {
      if (err.code === 'AI_CONSENT_REQUIRED') { setConsentFor(target); return }
      setEntry(err.entry || target)
      setNotice(err.message || 'We couldn\'t read this page automatically. You can type it in below.')
      setView('verify'); setParams({ entry: target._id }, { replace: true })
    }
  }

  async function handlePages(files, inputMethod) {
    setError(''); setNotice(''); setView('working'); setWorkingLabel('Uploading your pages securely…')
    try {
      const { entry: e } = await api.uploadDayFramePages(files, {
        inputMethod, journalDate: newDate, journalDateSource: dateTouched ? 'user' : undefined,
      })
      if (inputMethod === 'tablet') clearTabletDraft()
      setEntry(e)
      refresh()
      let activeSettings = settings
      if (!activeSettings) {
        activeSettings = await api.getDayFrameSettings().catch(() => null)
        if (activeSettings) setSettings(activeSettings)
      }
      if (!activeSettings?.aiAvailable) { setNotice('Handwriting recognition isn\'t available right now — please type your entry below.'); setView('verify'); return }
      if (activeSettings?.aiConsent?.dayFrameExtraction) await runExtraction(e, false)
      else { setConsentFor(e); setView('verify') }
    } catch (err) {
      setError(err.message); setView(inputMethod)
    }
  }

  async function handleSaved(res, { verified }) {
    if (res.support) setSupport(res.support)
    setEntry(res.entry)
    setNotice(res.aiError || '')
    refresh()
    if (verified) { setView('entry'); setParams({ entry: res.entry._id }, { replace: true }); window.scrollTo({ top: 0 }) } else goHome()
  }

  const drafts = entries.filter((e) => !e.userVerified)
  const saved = entries.filter((e) => e.userVerified)

  // ── creation / review views ──────────────────────────────────────────────
  if (view !== 'home') {
    return (
      <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 md:py-8">
        {view !== 'entry' && (
          <button onClick={goHome} className="flex items-center gap-1.5 text-sm mb-5" style={{ color: 'var(--color-text-muted)' }}><ArrowLeft size={16} /> DayFrame</button>
        )}
        {error && <div className="mb-4 text-sm p-3 rounded-2xl" style={{ background: 'rgba(200,70,70,0.08)', color: '#B4413C' }}>{error}</div>}
        {notice && (view === 'verify' || view === 'entry') && (
          <div className="mb-4 text-sm p-3 rounded-2xl flex justify-between gap-3" style={{ background: 'rgba(217,130,43,0.09)', color: '#8A5210' }}>
            {notice}<button onClick={() => setNotice('')} aria-label="Dismiss">×</button>
          </div>
        )}

        {view === 'tablet' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
              <div>
                <h1 className="font-serif text-3xl" style={{ color: 'var(--color-text)' }}>Write today's page</h1>
                <p className="text-sm mt-1" style={{ color: 'var(--color-text-muted)' }}>Use your stylus or finger. Your writing is kept on this device until you continue.</p>
              </div>
              <DateField value={newDate} onChange={(v) => { setNewDate(v); setDateTouched(true) }} />
            </div>
            <HandwritingCanvas onDone={(files) => handlePages(files, 'tablet')} onCancel={goHome} />
          </>
        )}

        {view === 'upload' && (
          <>
            <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
              <div>
                <h1 className="font-serif text-3xl" style={{ color: 'var(--color-text)' }}>Upload your handwritten page</h1>
                <p className="text-sm mt-1" style={{ color: 'var(--color-text-muted)' }}>Straighten, crop and brighten each page so it reads clearly.</p>
              </div>
              <DateField value={newDate} onChange={(v) => { setNewDate(v); setDateTouched(true) }} />
            </div>
            <PaperUpload maxPages={settings?.limits?.maxPages || 6} onDone={(files) => handlePages(files, 'paper')} onCancel={goHome} />
            <p className="text-xs mt-4" style={{ color: 'var(--color-text-faint)' }}>If you wrote the date on your page, we'll try to read it — you can confirm it on the next screen.</p>
          </>
        )}

        {view === 'working' && <Spinner label={workingLabel} />}

        {view === 'verify' && entry && (
          <VerificationScreen
            key={`${entry._id}:${entry.updatedAt}`}
            entry={entry}
            aiAvailable={settings?.aiAvailable}
            onRetryExtract={(target) => runExtraction(target, false)}
            onSaved={handleSaved}
            onCancel={() => (entry.userVerified ? setView('entry') : goHome())}
            onDeleted={() => { refresh(); goHome() }}
          />
        )}

        {view === 'entry' && entry && (
          <EntryDetail
            entry={entry}
            onBack={goHome}
            onEdit={() => setView('verify')}
            onDeleted={() => { refresh(); goHome() }}
            onUpdated={(res) => { setEntry(res.entry); if (res.support) setSupport(res.support); refresh() }}
          />
        )}

        <ConsentDialog
          open={Boolean(consentFor)}
          onClose={() => { setConsentFor(null); if (view === 'working') setView('verify') }}
          onManual={() => { setConsentFor(null); setView('verify') }}
          onAccept={() => { const t = consentFor; setConsentFor(null); runExtraction(t, true) }}
        />
        {support && <SafetyModeModal support={support} onClose={() => setSupport(null)} />}
      </div>
    )
  }

  // ── home ──────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 md:py-10 flex flex-col gap-10">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-[2rem] p-7 md:p-10"
        style={{ background: 'linear-gradient(135deg, #FFFDF8 0%, color-mix(in srgb, var(--color-primary) 10%, #FFFDF8) 100%)', border: '1px solid rgba(0,0,0,0.05)', boxShadow: '0 20px 60px rgba(60,40,30,0.08)' }}>
        <div aria-hidden className="absolute inset-0 pointer-events-none" style={{ backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0 31px, rgba(160,140,120,0.12) 31px 32px)' }} />
        <div className="relative flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="max-w-xl">
            <div className="text-[11px] uppercase tracking-[0.2em] mb-3" style={{ color: 'var(--color-primary)' }}>Handwritten journal</div>
            <h1 className="font-serif text-4xl md:text-5xl mb-3" style={{ color: '#2E2A33', letterSpacing: '-0.02em' }}>DayFrame</h1>
            <p className="text-base leading-relaxed" style={{ color: '#5A5360' }}>
              Write your day by hand — on a tablet or on paper. DayFrame turns your handwriting into a searchable memory, keeps the original page safe, and reflects it back gently over time.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button size="lg" onClick={() => setChooser(true)}><Plus size={16} /> New journal entry</Button>
            <button onClick={() => setSettingsOpen(true)} className="p-3 rounded-2xl" style={{ background: 'rgba(255,255,255,0.7)', color: '#5A5360' }} aria-label="DayFrame settings"><Settings2 size={18} /></button>
          </div>
        </div>
      </section>

      {error && <div className="text-sm p-3 rounded-2xl" style={{ background: 'rgba(200,70,70,0.08)', color: '#B4413C' }}>{error}</div>}

      {/* Ways in */}
      <section className="grid sm:grid-cols-3 gap-4">
        <ActionTile icon={Tablet} title="Write on tablet" desc="Pen, eraser and multiple pages on the DayFrame template." onClick={() => startNew('tablet')} accent="var(--color-primary)" />
        <ActionTile icon={Camera} title="Upload handwritten journal" desc="Photograph or scan your paper pages — JPG, PNG, WEBP or PDF." onClick={() => startNew('upload')} accent="var(--color-accent)" />
        <ActionTile icon={FileDown} title="Download template" desc="A printable two-page reflection template with nine prompts." onClick={() => setTemplateOpen(true)} accent="#8A76C9" />
      </section>

      {/* Drafts */}
      {drafts.length > 0 && (
        <section>
          <SectionTitle eyebrow="Waiting for you" title="Pages to review" />
          <div className="flex flex-col gap-2">
            {drafts.map((d) => (
              <Card key={d._id} className="p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Clock3 size={16} style={{ color: '#D9822B' }} />
                  <div>
                    <div className="text-sm font-medium" style={{ color: 'var(--color-text)' }}>{formatJournalDate(d.journalDate)}</div>
                    <div className="text-xs" style={{ color: 'var(--color-text-faint)' }}>{d.pages.length} page{d.pages.length === 1 ? '' : 's'} · {d.status === 'extraction_failed' ? 'needs typing' : d.status === 'uploaded' ? 'not read yet' : 'ready to check'}</div>
                  </div>
                </div>
                <Button size="sm" variant="soft" onClick={() => openEntry(d._id, { edit: true })}><PenLine size={13} /> Review</Button>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Calendar + insights */}
      <section className="grid lg:grid-cols-2 gap-5">
        <DayFrameCalendar onOpenEntry={(id) => openEntry(id)} refreshKey={refreshKey} />
        <InsightsPanel refreshKey={refreshKey} aiEnabled={settings?.aiConsent?.dayFrameAnalysis !== false && settings?.aiAvailable} />
      </section>

      {/* Search */}
      <section>
        <SectionTitle eyebrow="Ask in your own words" title="Search your handwritten memories" />
        <SearchPanel onOpenEntry={(id) => openEntry(id)} />
      </section>

      {/* Memory cards */}
      <section>
        <SectionTitle eyebrow="Daily memories" title="Previous entries" />
        {loadingList ? <Spinner /> : saved.length === 0 ? (
          <Card className="p-10 text-center">
            <div className="font-serif text-xl mb-2" style={{ color: 'var(--color-text)' }}>Your first page is waiting</div>
            <p className="text-sm mb-5 max-w-md mx-auto" style={{ color: 'var(--color-text-muted)' }}>Write a few lines about today — what happened, how it felt, one thing you're grateful for.</p>
            <Button onClick={() => setChooser(true)}><Plus size={15} /> New journal entry</Button>
          </Card>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {saved.map((e, i) => <MemoryCard key={e._id} entry={e} index={i} onOpen={() => openEntry(e._id)} onEdit={() => openEntry(e._id, { edit: true })} />)}
          </div>
        )}
      </section>

      <p className="text-[11px] text-center pb-4" style={{ color: 'var(--color-text-faint)' }}>
        Handwriting recognition and reflections use Google Gemini and MindMirror's models, only with your permission. Reflections are not a diagnosis.
      </p>

      <Modal open={chooser} onClose={() => setChooser(false)} title="How would you like to write today?">
        <div className="grid sm:grid-cols-2 gap-3">
          <ActionTile icon={Tablet} title="On this tablet" desc="Write directly with a stylus or finger." onClick={() => startNew('tablet')} accent="var(--color-primary)" />
          <ActionTile icon={Camera} title="On paper" desc="Upload a photo or scan of your page." onClick={() => startNew('upload')} accent="var(--color-accent)" />
        </div>
        <button onClick={() => { setChooser(false); setTemplateOpen(true) }} className="mt-4 text-sm underline" style={{ color: 'var(--color-text-muted)' }}>Need the printable template first?</button>
      </Modal>
      <TemplateDialog open={templateOpen} onClose={() => setTemplateOpen(false)} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings}
        onChange={async (patch) => setSettings(await api.updateDayFrameSettings(patch))} />
      {support && <SafetyModeModal support={support} onClose={() => setSupport(null)} />}
    </div>
  )
}
