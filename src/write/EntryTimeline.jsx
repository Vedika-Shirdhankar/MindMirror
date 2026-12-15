// src/write/EntryTimeline.jsx — entries grouped by month, in the Timeline page's style.
// Used by Past Entries (/write/entries) and the Write page preview.
// Shows only what the user wrote or recorded: no AI mood score, summary or themes.
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { format, parseISO } from 'date-fns'
import { Sparkles } from 'lucide-react'

// Dot / tag colour per source (not per mood).
export const SOURCE_STYLE = {
  dayframe: { color: '#5DCAA5', key: 'sourceDaily' },
  journal: { color: '#8B82EC', key: 'sourceJournal' },
  video: { color: '#EF9F27', key: 'sourceVideo' },
  studio: { color: '#D4537E', key: 'sourceStudio' },
}

// Journal Studio's mood words (same list as the StudioEntry model).
export const STUDIO_MOODS = ['happy', 'peaceful', 'grateful', 'excited', 'sad', 'anxious', 'overwhelmed', 'angry', 'hopeful', 'numb']

// Remove Markdown symbols (**bold**, ### headings, links…) so excerpts read as plain text.
export function plainText(s = '') {
  return String(s)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(^|\s)#{1,6}\s+/g, '$1')
    .replace(/(\*\*|__|\*|_|~~|`)/g, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// The mood only as the user recorded it, in its own scale. The Journal 1–10 value is left
// out: entries written on the Journal page get a default of 5 the user never chose.
export function recordedMood(item, t) {
  const m = item?.signals?.selfMood
  if (!m || m.value == null || m.value === '') return null
  if (m.scale === 'rating5') return t('pastEntries.dayRating', { value: m.value })
  if (m.scale === 'label') {
    const word = STUDIO_MOODS.includes(m.value) ? t(`pastEntries.moods.${m.value}`) : m.value
    return t('pastEntries.moodWord', { value: word })
  }
  return null
}

function groupByMonth(items) {
  const groups = []
  const index = new Map()
  items.forEach((e) => {
    const key = format(parseISO(e.date), 'MMMM yyyy')
    if (!index.has(key)) { index.set(key, groups.length); groups.push([key, []]) }
    groups[index.get(key)][1].push(e)
  })
  return groups
}

export default function EntryTimeline({ items }) {
  const { t } = useTranslation()
  const navigate = useNavigate()

  const open = (e) => navigate(e.openUrl, e.sourceType === 'journal' ? { state: { highlightEntryId: e.sourceId } } : undefined)

  return groupByMonth(items).map(([month, monthItems]) => (
    <section key={month} className="mb-10" aria-label={month}>
      <div className="flex items-center gap-3 mb-5">
        <div className="flex items-center gap-2">
          <Sparkles size={12} aria-hidden="true" style={{ color: 'var(--color-primary)', opacity: 0.7 }} />
          <h2 className="text-xs font-semibold tracking-widest uppercase" style={{ color: 'var(--color-primary)', opacity: 0.85 }}>{month}</h2>
        </div>
        <div className="flex-1 h-px" style={{ background: 'rgba(139,130,236,0.15)' }} />
        <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.entriesCount', { count: monthItems.length })}</span>
      </div>

      <div className="relative pl-7">
        <div className="absolute left-2.5 top-0 bottom-0 w-px" aria-hidden="true"
          style={{ background: 'linear-gradient(to bottom, rgba(139,130,236,0.3), rgba(100,216,180,0.1))' }} />
        <ul className="flex flex-col gap-3">
          {monthItems.map((e) => {
            const src = SOURCE_STYLE[e.sourceType] || SOURCE_STYLE.journal
            const mood = recordedMood(e, t)
            const text = plainText(e.excerpt)
            return (
              <li key={e.id} className="relative">
                <div className="absolute -left-5 top-4 w-3.5 h-3.5 rounded-full" aria-hidden="true"
                  style={{ background: src.color, border: '2px solid var(--color-bg)', boxShadow: `0 0 10px ${src.color}60` }} />
                <button type="button" onClick={() => open(e)}
                  className="w-full text-left rounded-2xl p-4 transition-all duration-200 hover:scale-[1.01] focus-visible:outline focus-visible:outline-2"
                  style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)', backdropFilter: 'blur(12px)' }}>
                  <div className="flex items-center gap-2 flex-wrap mb-2">
                    <span className="text-xs font-medium" style={{ color: 'var(--color-text-muted)' }}>{format(parseISO(e.date), 'MMMM d, yyyy')}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full font-medium"
                      style={{ background: `${src.color}15`, color: 'var(--color-text)', border: `1px solid ${src.color}55` }}>
                      {t(`pastEntries.${src.key}`)}
                    </span>
                    {mood && (
                      <span className="text-xs px-2 py-0.5 rounded-full"
                        style={{ background: 'rgba(93,202,165,0.1)', color: 'var(--color-text)', border: '1px solid rgba(93,202,165,0.35)' }}>
                        {mood} · <span style={{ color: 'var(--color-text-muted)' }}>{t('pastEntries.youRecorded')}</span>
                      </span>
                    )}
                  </div>
                  {e.title && plainText(e.title) !== text.slice(0, plainText(e.title).length) && (
                    <p className="text-sm font-semibold mb-1" style={{ color: 'var(--color-text)' }}>{plainText(e.title)}</p>
                  )}
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--color-text)', opacity: 0.85 }}>
                    {text.length > 180 ? `${text.slice(0, 180)}…` : text}
                  </p>
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  ))
}
