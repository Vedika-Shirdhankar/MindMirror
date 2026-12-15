// src/dayframe/components/VerificationScreen.jsx
// Side-by-side review of the original handwriting and the extracted text.
// Nothing is analysed until the user confirms here.

import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, ZoomIn, Calendar, Info, PenLine, Sparkles } from 'lucide-react'
import * as api from '../../lib/api.js'
import { SECTIONS, CHECKIN_PERIODS, MARKER_RE, countMarkers, countContentMarkers, emptyContent, localTodayIso } from '../template.js'
import { AuthImage, Button, Card, Chip, ConfidenceChip, Modal } from './ui.jsx'

/** Textarea with unreadable / uncertain markers highlighted behind the text. */
function HighlightTextarea({ value, onChange, placeholder, minRows = 2, ariaLabel }) {
  const taRef = useRef(null)
  const backRef = useRef(null)
  useLayoutEffect(() => {
    const ta = taRef.current
    if (!ta) return
    ta.style.height = 'auto'
    ta.style.height = `${Math.max(ta.scrollHeight, minRows * 24 + 20)}px`
  }, [value, minRows])

  const parts = String(value || '').split(MARKER_RE)
  const shared = 'w-full px-3.5 py-2.5 text-sm leading-6 whitespace-pre-wrap break-words font-sans'
  return (
    <div className="relative rounded-2xl" style={{ background: 'var(--color-bg)', border: `1px solid ${countMarkers(value) ? 'rgba(217,130,43,0.45)' : 'var(--color-surface-border, color-mix(in srgb, var(--color-text) 14%, transparent))'}` }}>
      <div ref={backRef} aria-hidden="true" className={`${shared} absolute inset-0 overflow-hidden pointer-events-none`} style={{ color: 'transparent' }}>
        {parts.map((p, i) => (i % 2 === 1 // split() with a capture group puts markers at odd indices
          ? <mark key={i} style={{ background: 'rgba(240,170,60,0.35)', color: 'transparent', borderRadius: 4 }}>{p}</mark>
          : <span key={i}>{p}</span>))}
        {'\n'}
      </div>
      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onScroll={(e) => { if (backRef.current) backRef.current.scrollTop = e.target.scrollTop }}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`${shared} relative block resize-none bg-transparent outline-none`}
        style={{ color: 'var(--color-text)', caretColor: 'var(--color-text)' }}
      />
    </div>
  )
}

const toLines = (arr) => (arr || []).join('\n')
const fromLines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean)

export default function VerificationScreen({ entry, onSaved, onCancel, onDeleted, onRetryExtract, aiAvailable }) {
  const initial = entry.structuredContent || emptyContent()
  const [content, setContent] = useState(() => ({
    ...emptyContent(),
    ...initial,
    emotionalCheckIn: { ...emptyContent().emotionalCheckIn, ...(initial.emotionalCheckIn || {}) },
  }))
  // list sections are edited as text (one item per line)
  const [listText, setListText] = useState({ activities: toLines(initial.activities), gratitude: toLines(initial.gratitude) })
  const [journalDate, setJournalDate] = useState(entry.journalDate || localTodayIso())
  const [page, setPage] = useState(0)
  const [zoom, setZoom] = useState(false)
  const [saving, setSaving] = useState(null) // 'draft' | 'verify'
  const [error, setError] = useState('')
  const [confirmMarkers, setConfirmMarkers] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const conf = entry.extractionConfidence || {}
  const sectionConf = conf.sections || {}
  const isEdit = entry.userVerified
  const manual = entry.extractionMethod !== 'ai' && !entry.originalExtraction

  const payload = useMemo(() => ({
    ...content,
    activities: fromLines(listText.activities),
    gratitude: fromLines(listText.gratitude),
  }), [content, listText])
  const remaining = countContentMarkers(payload)

  const setField = (key, value) => setContent((c) => ({ ...c, [key]: value }))
  const setCheckIn = (period, value) => setContent((c) => ({ ...c, emotionalCheckIn: { ...c.emotionalCheckIn, [period]: value } }))

  async function save(verify) {
    setError('')
    if (!journalDate) { setError('Please choose a journal date before saving.'); return }
    if (verify && remaining > 0 && !confirmMarkers) { setConfirmMarkers(true); return }
    setConfirmMarkers(false)
    setSaving(verify ? 'verify' : 'draft')
    try {
      const res = await api.updateDayFrameEntry(entry._id, { structuredContent: payload, journalDate, ...(verify ? { verify: true } : {}) })
      onSaved?.(res, { verified: verify || isEdit })
    } catch (e) {
      setError(e.message || 'Could not save. Please try again.')
    } finally {
      setSaving(null)
    }
  }

  async function discard() {
    if (!window.confirm('Discard this entry and delete its uploaded pages?')) return
    setDeleting(true)
    try {
      await api.deleteDayFrameEntry(entry._id)
      api.forgetDayFrameImages(entry._id)
      onDeleted?.()
    } catch (e) {
      setError(e.message)
      setDeleting(false)
    }
  }

  const dateNote = entry.journalDateSource === 'detected'
    ? { tone: 'ok', text: 'Read from your page — please confirm' }
    : entry.journalDateSource === 'user'
      ? { tone: 'neutral', text: 'Chosen by you' }
      : { tone: 'warn', text: entry.extractionMethod === 'ai' ? 'No date found on the page — please confirm' : 'Please confirm the date' }

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-6 items-start">
      {/* ── Original handwriting ── */}
      <div className="lg:sticky lg:top-20 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="text-[11px] uppercase tracking-[0.14em]" style={{ color: 'var(--color-text-faint)' }}>Your handwriting</div>
          <div className="flex gap-1">
            {entry.pages.map((p) => (
              <button key={p.index} onClick={() => setPage(p.index)} className="text-xs w-7 h-7 rounded-full"
                style={{ background: page === p.index ? 'var(--color-primary)' : 'color-mix(in srgb, var(--color-text) 7%, transparent)', color: page === p.index ? '#fff' : 'var(--color-text-muted)' }}>
                {p.index + 1}
              </button>
            ))}
          </div>
        </div>
        <div className="relative rounded-2xl overflow-hidden" style={{ background: '#F6F1E8', boxShadow: '0 10px 40px rgba(60,40,30,0.12)' }}>
          <AuthImage src={entry.pages[page]?.url} alt={`Handwritten page ${page + 1}`} className="w-full h-auto block min-h-[320px] object-contain cursor-zoom-in" onClick={() => setZoom(true)} />
          <button onClick={() => setZoom(true)} className="absolute top-3 right-3 p-2 rounded-full" style={{ background: 'rgba(255,255,255,0.85)' }} aria-label="Zoom"><ZoomIn size={15} /></button>
        </div>
        {entry.extractionMeta?.isJournalPage === false && (
          <div className="flex items-start gap-2 text-xs p-3 rounded-2xl" style={{ background: 'rgba(217,130,43,0.1)', color: '#8A5210' }}>
            <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" /> This doesn't look like a handwritten journal page. You can still type your entry on the right.
          </div>
        )}
      </div>

      {/* ── Extracted text ── */}
      <div className="flex flex-col gap-4">
        <Card className="p-5">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-serif text-2xl" style={{ color: 'var(--color-text)' }}>{isEdit ? 'Edit your entry' : 'Check your words'}</h2>
              <p className="text-sm mt-1 max-w-md" style={{ color: 'var(--color-text-muted)' }}>
                {manual
                  ? 'Type what you wrote under each heading. Leave anything blank that you left blank.'
                  : 'Compare with your page and fix anything that was misread. Highlighted spots were hard to read.'}
              </p>
            </div>
            {!manual && conf.overall && (
              <div className="flex flex-col items-end gap-1">
                <ConfidenceChip level={conf.overall} />
                {remaining > 0
                  ? <span className="text-xs" style={{ color: '#9A5A12' }}>{remaining} spot{remaining === 1 ? '' : 's'} to check</span>
                  : <span className="text-xs flex items-center gap-1" style={{ color: '#3E7A59' }}><CheckCircle2 size={12} /> Nothing flagged</span>}
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm" style={{ color: 'var(--color-text)' }}>
              <Calendar size={15} style={{ color: 'var(--color-primary)' }} />
              <input type="date" value={journalDate} max={localTodayIso()} onChange={(e) => setJournalDate(e.target.value)}
                className="px-3 py-1.5 rounded-xl text-sm" style={{ background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.1))', color: 'var(--color-text)' }} aria-label="Journal date" />
            </label>
            <Chip tone={dateNote.tone}>{dateNote.text}</Chip>
            {entry.extractionMeta?.dateAsWritten && <span className="text-xs" style={{ color: 'var(--color-text-faint)' }}>Written as “{entry.extractionMeta.dateAsWritten}”</span>}
            {!isEdit && aiAvailable && entry.pages?.length > 0 && onRetryExtract && (
              <Button size="sm" variant="soft" onClick={() => onRetryExtract(entry)} className="ml-auto">
                <Sparkles size={13} /> {entry.status === 'extraction_failed' || entry.status === 'uploaded' || manual ? 'Read handwriting with AI' : 'Re-read page'}
              </Button>
            )}
          </div>
        </Card>

        {SECTIONS.map((s) => (
          <Card key={s.key} className="p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold" style={{ background: 'color-mix(in srgb, var(--color-primary) 12%, transparent)', color: 'var(--color-primary)' }}>{s.number}</span>
                <div>
                  <div className="font-serif text-base" style={{ color: 'var(--color-text)' }}>{s.label}</div>
                  {s.prompt && <div className="text-xs italic" style={{ color: 'var(--color-text-faint)' }}>{s.prompt}</div>}
                </div>
              </div>
              {!manual && <ConfidenceChip level={sectionConf[s.key]} />}
            </div>

            {s.key === 'emotionalCheckIn' ? (
              <div className="flex flex-col gap-2.5">
                {CHECKIN_PERIODS.map((p) => (
                  <div key={p} className="grid grid-cols-[84px_1fr] items-start gap-2">
                    <span className="text-xs font-medium capitalize pt-3" style={{ color: 'var(--color-text-muted)' }}>{p}</span>
                    <HighlightTextarea value={content.emotionalCheckIn[p]} onChange={(v) => setCheckIn(p, v)} minRows={1} placeholder="Only what you wrote" ariaLabel={`Feeling in the ${p}`} />
                  </div>
                ))}
                <div className="flex items-center gap-2 flex-wrap mt-1">
                  <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Today overall (optional)</span>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} onClick={() => setField('dayRating', content.dayRating === n ? null : n)} aria-pressed={content.dayRating === n}
                      className="w-8 h-8 rounded-full text-sm transition-all"
                      style={{ background: content.dayRating === n ? 'var(--color-primary)' : 'transparent', color: content.dayRating === n ? '#fff' : 'var(--color-text-muted)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.12))' }}>
                      {n}
                    </button>
                  ))}
                  <span className="text-[11px]" style={{ color: 'var(--color-text-faint)' }}>1 = very hard · 5 = really good</span>
                </div>
                <p className="text-[11px] flex items-center gap-1" style={{ color: 'var(--color-text-faint)' }}>
                  <Info size={11} /> MindMirror only uses feelings you wrote yourself — blank is perfectly fine.
                </p>
              </div>
            ) : s.key === 'activities' || s.key === 'gratitude' ? (
              <>
                <HighlightTextarea value={listText[s.key]} onChange={(v) => setListText((l) => ({ ...l, [s.key]: v }))} minRows={3} placeholder="One per line" ariaLabel={s.label} />
                <div className="text-[11px] mt-1.5" style={{ color: 'var(--color-text-faint)' }}>One item per line</div>
              </>
            ) : (
              <HighlightTextarea value={content[s.key]} onChange={(v) => setField(s.key, v)} minRows={2} placeholder="Leave blank if you didn't write anything here" ariaLabel={s.label} />
            )}
          </Card>
        ))}

        <Card className="p-5">
          <div className="font-serif text-base mb-1" style={{ color: 'var(--color-text)' }}>Anything else on the page</div>
          <div className="text-xs mb-3" style={{ color: 'var(--color-text-faint)' }}>Notes outside the template sections</div>
          <HighlightTextarea value={content.additionalText} onChange={(v) => setField('additionalText', v)} minRows={2} ariaLabel="Other notes" />
        </Card>

        {entry.uncertainSegments?.length > 0 && (
          <details className="text-sm rounded-2xl p-4" style={{ background: 'rgba(217,130,43,0.07)' }}>
            <summary className="cursor-pointer font-medium" style={{ color: '#8A5210' }}>Why some words were flagged ({entry.uncertainSegments.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {entry.uncertainSegments.map((u, i) => (
                <li key={i} className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  <strong>{SECTIONS.find((s) => s.key === u.section)?.label || 'Page'}:</strong> “{u.text}” {u.reason && `— ${u.reason}`}
                </li>
              ))}
            </ul>
          </details>
        )}

        {error && <div className="text-sm p-3 rounded-2xl" style={{ background: 'rgba(200,70,70,0.08)', color: '#B4413C' }}>{error}</div>}

        <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl"
          style={{ background: 'var(--color-bg)', boxShadow: '0 10px 30px rgba(0,0,0,0.10)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.06))' }}>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onCancel} disabled={Boolean(saving)}>Back</Button>
            {!isEdit && <Button variant="danger" onClick={discard} disabled={Boolean(saving) || deleting}>Discard</Button>}
          </div>
          <div className="flex gap-2">
            {!isEdit && <Button variant="soft" onClick={() => save(false)} disabled={Boolean(saving)}>{saving === 'draft' ? 'Saving…' : 'Save for later'}</Button>}
            <Button onClick={() => save(true)} disabled={Boolean(saving)}>
              <PenLine size={15} /> {saving === 'verify' ? 'Saving & reflecting…' : isEdit ? 'Save changes' : 'Looks right — save entry'}
            </Button>
          </div>
        </div>
        <p className="text-[11px] text-center -mt-1" style={{ color: 'var(--color-text-faint)' }}>
          Reflections are generated only after you confirm, and only from the text above.
        </p>
      </div>

      <Modal open={zoom} onClose={() => setZoom(false)} title={`Page ${page + 1}`} wide>
        <AuthImage src={entry.pages[page]?.url} alt={`Handwritten page ${page + 1}, enlarged`} className="w-full h-auto rounded-xl" />
      </Modal>

      <Modal open={confirmMarkers} onClose={() => setConfirmMarkers(false)} title="Some spots are still highlighted">
        <p className="text-sm mb-5" style={{ color: 'var(--color-text-muted)' }}>
          {remaining} word{remaining === 1 ? ' is' : 's are'} still marked as unreadable or uncertain. You can fix them, or save as-is — they'll stay marked in your entry.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmMarkers(false)}>Keep editing</Button>
          <Button onClick={() => save(true)}>Save anyway</Button>
        </div>
      </Modal>
    </div>
  )
}
