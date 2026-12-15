// src/dayframe/components/EntryDetail.jsx
// A saved DayFrame entry: original pages, the user's own words, and — kept visibly
// separate — AI-generated reflections.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft, Pencil, Trash2, Sparkles, RefreshCw, Tablet, FileImage, BookOpen, Info, Heart, ChevronDown,
} from 'lucide-react'
import * as api from '../../lib/api.js'
import { SECTIONS, CHECKIN_PERIODS, sectionHasContent } from '../template.js'
import { AuthImage, Button, Card, Chip, Modal, formatJournalDate } from './ui.jsx'
import { MemoryConnections } from '../../memory/MemoryShared.jsx'

function Words({ content }) {
  const shown = SECTIONS.filter((s) => sectionHasContent(content, s.key))
  if (!shown.length && !content.additionalText) {
    return <p className="text-sm" style={{ color: 'var(--color-text-faint)' }}>No text saved for this entry.</p>
  }
  return (
    <div className="flex flex-col gap-5">
      {shown.map((s) => (
        <div key={s.key}>
          <div className="text-[11px] uppercase tracking-[0.12em] mb-1.5" style={{ color: 'var(--color-text-faint)' }}>{s.number}. {s.label}</div>
          {s.key === 'emotionalCheckIn' ? (
            <dl className="grid grid-cols-[88px_1fr] gap-y-1 text-sm">
              {CHECKIN_PERIODS.filter((p) => content.emotionalCheckIn?.[p]).map((p) => (
                <div key={p} className="contents">
                  <dt className="capitalize" style={{ color: 'var(--color-text-muted)' }}>{p}</dt>
                  <dd style={{ color: 'var(--color-text)' }}>{content.emotionalCheckIn[p]}</dd>
                </div>
              ))}
            </dl>
          ) : Array.isArray(content[s.key]) ? (
            <ul className="text-sm space-y-1 list-disc pl-5" style={{ color: 'var(--color-text)' }}>
              {content[s.key].map((x, i) => <li key={i}>{x}</li>)}
            </ul>
          ) : (
            <p className="text-[15px] leading-7 whitespace-pre-wrap" style={{ color: 'var(--color-text)', fontFamily: "'Fraunces', Georgia, serif" }}>{content[s.key]}</p>
          )}
        </div>
      ))}
      {content.dayRating && (
        <div className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Today overall: <strong style={{ color: 'var(--color-text)' }}>{content.dayRating}/5</strong> <span className="text-xs">(your rating)</span></div>
      )}
      {content.additionalText && (
        <div>
          <div className="text-[11px] uppercase tracking-[0.12em] mb-1.5" style={{ color: 'var(--color-text-faint)' }}>Other notes</div>
          <p className="text-[15px] leading-7 whitespace-pre-wrap" style={{ color: 'var(--color-text)', fontFamily: "'Fraunces', Georgia, serif" }}>{content.additionalText}</p>
        </div>
      )}
    </div>
  )
}

function ListBlock({ title, items }) {
  if (!items?.length) return null
  return (
    <div>
      <div className="text-xs font-semibold mb-1.5" style={{ color: 'var(--color-text-muted)' }}>{title}</div>
      <ul className="text-sm space-y-1" style={{ color: 'var(--color-text)' }}>
        {items.map((x, i) => <li key={i} className="flex gap-2"><span style={{ color: 'var(--color-primary)' }}>•</span>{x}</li>)}
      </ul>
    </div>
  )
}

const ML_LABELS = { normal: 'No notable patterns', anxiety: 'Worry-related language', depression: 'Low-mood language', stress: 'Stress-related language', suicidal: 'Language that may need support', bipolar: 'Mood-variability language', 'personality disorder': 'Relational-pattern language' }

export default function EntryDetail({ entry, onBack, onEdit, onDeleted, onUpdated }) {
  const [page, setPage] = useState(0)
  const [zoom, setZoom] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState('')
  const [showModel, setShowModel] = useState(false)

  const content = entry.structuredContent || {}
  const ai = entry.aiAnalysis || {}
  const daily = ai.daily
  const sr = ai.selfReported

  async function remove() {
    setBusy('delete')
    try {
      await api.deleteDayFrameEntry(entry._id)
      api.forgetDayFrameImages(entry._id)
      onDeleted?.()
    } catch (e) {
      setError(e.message); setBusy(null)
    }
  }

  async function reanalyze() {
    setBusy('analyze'); setError('')
    try {
      const res = await api.reanalyzeDayFrameEntry(entry._id)
      onUpdated?.(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button onClick={onBack} className="flex items-center gap-1.5 text-sm" style={{ color: 'var(--color-text-muted)' }}><ArrowLeft size={16} /> All entries</button>
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={onEdit}><Pencil size={14} /> Edit text</Button>
          <Button variant="danger" size="sm" onClick={() => setConfirmDelete(true)}><Trash2 size={14} /> Delete</Button>
        </div>
      </div>

      <div>
        <div className="flex items-center gap-2 mb-2 flex-wrap">
          <Chip tone="primary">{entry.inputMethod === 'tablet' ? <><Tablet size={11} /> Written on tablet</> : <><FileImage size={11} /> Paper upload</>}</Chip>
          {entry.categories?.map((c) => <Chip key={c}>{c}</Chip>)}
        </div>
        <h1 className="font-serif text-3xl md:text-4xl" style={{ color: 'var(--color-text)', letterSpacing: '-0.01em' }}>{formatJournalDate(entry.journalDate)}</h1>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-6 items-start">
        {/* Original */}
        <div className="flex flex-col gap-3 lg:sticky lg:top-20">
          <div className="rounded-2xl overflow-hidden" style={{ background: '#F6F1E8', boxShadow: '0 12px 40px rgba(60,40,30,0.14)', transform: 'rotate(-0.4deg)' }}>
            <AuthImage src={entry.pages[page]?.url} alt={`Original handwritten page ${page + 1}`} className="w-full h-auto block cursor-zoom-in min-h-[280px] object-contain" onClick={() => setZoom(true)} />
          </div>
          {entry.pages.length > 1 && (
            <div className="flex gap-1.5 justify-center">
              {entry.pages.map((p) => (
                <button key={p.index} onClick={() => setPage(p.index)} className="text-xs w-7 h-7 rounded-full"
                  style={{ background: page === p.index ? 'var(--color-primary)' : 'color-mix(in srgb, var(--color-text) 7%, transparent)', color: page === p.index ? '#fff' : 'var(--color-text-muted)' }}>{p.index + 1}</button>
              ))}
            </div>
          )}
          <p className="text-[11px] text-center" style={{ color: 'var(--color-text-faint)' }}>Original kept privately · only you can see it</p>
        </div>

        <div className="flex flex-col gap-5">
          {/* The user's words */}
          <Card className="p-6">
            <div className="flex items-center gap-2 mb-4">
              <BookOpen size={16} style={{ color: 'var(--color-primary)' }} />
              <h2 className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>Your words</h2>
            </div>
            <Words content={content} />
          </Card>

          {/* Self-reported feelings */}
          {sr && (
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-2">
                <Heart size={15} style={{ color: 'var(--color-accent)' }} />
                <h3 className="font-serif text-base" style={{ color: 'var(--color-text)' }}>How you said you felt</h3>
              </div>
              {sr.reported ? (
                <div className="flex flex-wrap gap-1.5">
                  {CHECKIN_PERIODS.flatMap((p) => (sr.periods?.[p]?.feelings || []).map((f) => (
                    <Chip key={`${p}-${f}`} tone="accent"><span className="capitalize opacity-60">{p}</span> {f}</Chip>
                  )))}
                  {CHECKIN_PERIODS.every((p) => !(sr.periods?.[p]?.feelings || []).length) && (
                    <span className="text-sm" style={{ color: 'var(--color-text-muted)' }}>You described your day in your own words above.</span>
                  )}
                </div>
              ) : (
                <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>No emotional check-in this time — that's completely okay.</p>
              )}
            </Card>
          )}

          {/* AI reflections */}
          <Card className="p-6" style={{ background: 'linear-gradient(135deg, color-mix(in srgb, var(--color-primary) 7%, var(--color-surface)) 0%, var(--color-surface) 70%)' }}>
            <div className="flex items-center justify-between gap-2 mb-1">
              <div className="flex items-center gap-2">
                <Sparkles size={16} style={{ color: 'var(--color-primary)' }} />
                <h2 className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>Reflections</h2>
              </div>
              <Chip>AI-generated</Chip>
            </div>
            <p className="text-[11px] mb-4" style={{ color: 'var(--color-text-faint)' }}>Based only on what you wrote. Not a diagnosis.</p>

            {entry.aiAnalysisStatus === 'skipped_no_consent' && (
              <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>AI reflections are turned off in your DayFrame settings. Your entry is saved and searchable by its words.</p>
            )}
            {entry.aiAnalysisStatus === 'pending' && <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Reflections are being prepared…</p>}

            {daily ? (
              <div className="flex flex-col gap-4">
                {daily.dailySummary && <p className="text-[15px] leading-7" style={{ color: 'var(--color-text)' }}>{daily.dailySummary}</p>}
                {daily.themes?.length > 0 && <div className="flex flex-wrap gap-1.5">{daily.themes.map((t) => <Chip key={t} tone="primary">{t}</Chip>)}</div>}
                <div className="grid sm:grid-cols-2 gap-4">
                  <ListBlock title="Important activities" items={daily.importantActivities} />
                  <ListBlock title="Positive experiences" items={daily.positiveExperiences} />
                  <ListBlock title="Challenges" items={daily.challenges} />
                  <ListBlock title="Personal reflections" items={daily.personalReflections} />
                </div>
                <ListBlock title="Things that have come up more than once" items={daily.possibleRecurringConcerns} />
                {daily.gentleReflection && (
                  <p className="text-sm italic pl-3" style={{ color: 'var(--color-text-muted)', borderLeft: '2px solid var(--color-primary)' }}>{daily.gentleReflection}</p>
                )}
              </div>
            ) : ['failed', 'partial', 'none'].includes(entry.aiAnalysisStatus) && (
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>Reflections couldn't be generated right now. Your entry is safely saved.</p>
                <Button size="sm" variant="soft" onClick={reanalyze} disabled={busy === 'analyze'}><RefreshCw size={13} className={busy === 'analyze' ? 'animate-spin' : ''} /> Try again</Button>
              </div>
            )}

            {ai.modelPrediction && (
              <div className="mt-5 pt-4" style={{ borderTop: '1px solid var(--color-surface-border, rgba(0,0,0,0.06))' }}>
                <button onClick={() => setShowModel((v) => !v)} className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--color-text-faint)' }}>
                  <Info size={12} /> Language-pattern signal <ChevronDown size={12} className={showModel ? 'rotate-180' : ''} />
                </button>
                {showModel && (
                  <div className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
                    <div><strong>{ML_LABELS[ai.modelPrediction.label] || ai.modelPrediction.label}</strong> · model confidence {Math.round((ai.modelPrediction.confidence || 0) * 100)}%</div>
                    <div className="mt-1">{ai.modelPrediction.disclaimer}</div>
                  </div>
                )}
              </div>
            )}
          </Card>

          {entry.linkedJournalEntry && (
            <Card className="p-5"><MemoryConnections sourceType="dayframe" sourceId={entry.linkedJournalEntry} compact /></Card>
          )}
          {entry.linkedJournalEntry && (
            <p className="text-xs" style={{ color: 'var(--color-text-faint)' }}>
              This entry also appears in your <Link to="/memory?tab=timeline" className="underline">Timeline</Link>, <Link to="/write/journal" className="underline">Journal</Link> and Smart Calendar.
            </p>
          )}
          {error && <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>}
        </div>
      </div>

      <Modal open={zoom} onClose={() => setZoom(false)} title={`Page ${page + 1}`} wide>
        <AuthImage src={entry.pages[page]?.url} alt={`Original page ${page + 1}, enlarged`} className="w-full h-auto rounded-xl" />
      </Modal>
      <Modal open={confirmDelete} onClose={() => setConfirmDelete(false)} title="Delete this entry?">
        <p className="text-sm mb-5" style={{ color: 'var(--color-text-muted)' }}>
          This permanently deletes the handwritten page images, the extracted text, its reflections and its copy in your journal timeline.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setConfirmDelete(false)}>Keep it</Button>
          <Button variant="danger" onClick={remove} disabled={busy === 'delete'}>{busy === 'delete' ? 'Deleting…' : 'Delete permanently'}</Button>
        </div>
      </Modal>
    </div>
  )
}
