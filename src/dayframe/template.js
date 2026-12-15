// src/dayframe/template.js
// One layout definition (in millimetres, A4) drives BOTH the printable PDF and the
// tablet writing canvas, so handwriting recognition sees the same structure either way.

export const SECTIONS = [
  { key: 'highlights',       number: 1, label: "Today's Highlights",           prompt: 'What happened today?' },
  { key: 'activities',       number: 2, label: 'Activities',                   prompt: 'What did I spend my time doing?' },
  { key: 'emotionalCheckIn', number: 3, label: 'Emotional Check-in',           prompt: 'How did I feel today?' },
  { key: 'positiveMoments',  number: 4, label: 'Something That Made Me Happy', prompt: '' },
  { key: 'challenges',       number: 5, label: 'Something That Was Difficult', prompt: '' },
  { key: 'learnings',        number: 6, label: 'What I Learned Today',         prompt: '' },
  { key: 'gratitude',        number: 7, label: 'Gratitude',                    prompt: "Three things I'm grateful for" },
  { key: 'tomorrowGoals',    number: 8, label: "Tomorrow's Goals",             prompt: '' },
  { key: 'futureSelfNote',   number: 9, label: 'A Note to My Future Self',     prompt: '' },
]

export const SECTION_BY_KEY = Object.fromEntries(SECTIONS.map((s) => [s.key, s]))
export const CHECKIN_PERIODS = ['morning', 'afternoon', 'evening', 'overall']

export const PAGE = { w: 210, h: 297, margin: 14 }

// Paper palette is fixed (independent of the app theme) so prints look consistent.
export const PAPER = {
  bg: '#FFFDF8',
  ink: '#3A3040',
  soft: '#6E6577',
  faint: '#A79FAF',
  rule: '#E3DACB',
  box: '#E9E0D2',
  accent: '#2F6F68',
  accentSoft: '#E4EFEC',
}

const PAGE_PLANS = {
  'template-1': {
    title: true,
    sections: [
      { key: 'highlights', h: 54 },
      { key: 'activities', h: 46 },
      { key: 'emotionalCheckIn', h: 74, kind: 'checkin' },
      { key: 'positiveMoments', h: 50 },
    ],
  },
  'template-2': {
    title: false,
    sections: [
      { key: 'challenges', h: 46 },
      { key: 'learnings', h: 40 },
      { key: 'gratitude', h: 44, kind: 'numbered', count: 3 },
      { key: 'tomorrowGoals', h: 42 },
      { key: 'futureSelfNote', h: 58 },
    ],
  },
  lined: { title: false, sections: [] },
}

export const DEFAULT_TABLET_PAGES = ['template-1', 'template-2']

const LINE_GAP = 8.5 // mm between ruled lines — comfortable for stylus and pen

/**
 * Returns drawing operations (mm units) for one page.
 * op types: rect {x,y,w,h,r,stroke,fill,lw}, line {x1,y1,x2,y2,color,lw}, text {x,y,text,size,font,weight,style,color,align},
 *           circle {cx,cy,r,stroke,lw}
 */
export function layoutPage(kind, { pageNumber = 1, pageCount = 2 } = {}) {
  const plan = PAGE_PLANS[kind] || PAGE_PLANS.lined
  const ops = []
  const { w, h, margin: m } = PAGE
  const inner = w - m * 2
  let y = m

  if (plan.title) {
    ops.push({ type: 'text', x: m, y: y + 9, text: 'DayFrame', size: 24, font: 'serif', weight: 'bold', color: PAPER.ink })
    ops.push({ type: 'text', x: m + 1, y: y + 15.5, text: 'A gentle frame for today', size: 9, font: 'sans', style: 'italic', color: PAPER.soft })
    // Date field
    ops.push({ type: 'text', x: w - m - 70, y: y + 9, text: 'Date', size: 9, font: 'sans', weight: 'bold', color: PAPER.soft })
    ops.push({ type: 'line', x1: w - m - 58, y1: y + 10, x2: w - m, y2: y + 10, color: PAPER.ink, lw: 0.35 })
    ops.push({ type: 'text', x: w - m - 58, y: y + 14.5, text: 'day / month / year', size: 6.5, font: 'sans', color: PAPER.faint })
    y += 24
  } else {
    ops.push({ type: 'text', x: m, y: y + 5, text: 'DayFrame', size: 11, font: 'serif', weight: 'bold', color: PAPER.ink })
    ops.push({ type: 'text', x: m + 22, y: y + 5, text: kind === 'lined' ? '· extra page' : '· continued', size: 8, font: 'sans', color: PAPER.soft })
    ops.push({ type: 'text', x: w - m - 70, y: y + 5, text: 'Date', size: 8, font: 'sans', weight: 'bold', color: PAPER.soft })
    ops.push({ type: 'line', x1: w - m - 58, y1: y + 6, x2: w - m, y2: y + 6, color: PAPER.ink, lw: 0.3 })
    y += 12
  }

  const gap = 4.5
  for (const sec of plan.sections) {
    const def = SECTION_BY_KEY[sec.key]
    ops.push({ type: 'rect', x: m, y, w: inner, h: sec.h, r: 3, stroke: PAPER.box, lw: 0.4 })
    // number badge + heading
    ops.push({ type: 'circle', cx: m + 6.5, cy: y + 6.5, r: 3.4, fill: PAPER.accentSoft, stroke: PAPER.accent, lw: 0.3 })
    ops.push({ type: 'text', x: m + 6.5, y: y + 7.7, text: String(def.number), size: 8, font: 'sans', weight: 'bold', color: PAPER.accent, align: 'center' })
    ops.push({ type: 'text', x: m + 12.5, y: y + 8, text: def.label, size: 11, font: 'serif', weight: 'bold', color: PAPER.ink })
    if (def.prompt) {
      ops.push({ type: 'text', x: w - m - 4, y: y + 8, text: def.prompt, size: 7.5, font: 'sans', style: 'italic', color: PAPER.soft, align: 'right' })
    }

    const top = y + 13
    const bottom = y + sec.h - 3
    if (sec.kind === 'checkin') {
      const rows = [['Morning', 'morning'], ['Afternoon', 'afternoon'], ['Evening', 'evening'], ['Overall', 'overall']]
      let ry = top + 6
      for (const [label] of rows) {
        ops.push({ type: 'text', x: m + 5, y: ry, text: label, size: 8, font: 'sans', weight: 'bold', color: PAPER.soft })
        ops.push({ type: 'line', x1: m + 27, y1: ry + 0.8, x2: w - m - 5, y2: ry + 0.8, color: PAPER.rule, lw: 0.3 })
        ry += 10.5
      }
      // Self-reported day rating (optional)
      const sy = ry + 3
      ops.push({ type: 'text', x: m + 5, y: sy, text: 'Today overall (circle one, optional)', size: 7.5, font: 'sans', color: PAPER.soft })
      for (let i = 1; i <= 5; i++) {
        const cx = m + 70 + (i - 1) * 11
        ops.push({ type: 'circle', cx, cy: sy - 1.3, r: 3.6, stroke: PAPER.faint, lw: 0.3 })
        ops.push({ type: 'text', x: cx, y: sy, text: String(i), size: 8, font: 'sans', color: PAPER.soft, align: 'center' })
      }
      ops.push({ type: 'text', x: m + 70 + 5 * 11, y: sy, text: '1 = very hard  ·  5 = really good', size: 6.5, font: 'sans', style: 'italic', color: PAPER.faint })
    } else if (sec.kind === 'numbered') {
      let ry = top + 7
      for (let i = 1; i <= sec.count; i++) {
        ops.push({ type: 'text', x: m + 6, y: ry, text: `${i}.`, size: 9, font: 'sans', weight: 'bold', color: PAPER.accent })
        ops.push({ type: 'line', x1: m + 13, y1: ry + 0.8, x2: w - m - 5, y2: ry + 0.8, color: PAPER.rule, lw: 0.3 })
        ry += 10
      }
    } else {
      for (let ry = top + LINE_GAP; ry <= bottom; ry += LINE_GAP) {
        ops.push({ type: 'line', x1: m + 5, y1: ry, x2: w - m - 5, y2: ry, color: PAPER.rule, lw: 0.3 })
      }
    }
    y += sec.h + gap
  }

  if (!plan.sections.length) {
    // lined extra page
    for (let ry = y + LINE_GAP; ry <= h - m - 8; ry += LINE_GAP) {
      ops.push({ type: 'line', x1: m, y1: ry, x2: w - m, y2: ry, color: PAPER.rule, lw: 0.3 })
    }
  }

  ops.push({
    type: 'text', x: w / 2, y: h - 7, size: 6.5, font: 'sans', color: PAPER.faint, align: 'center',
    text: `MindMirror · DayFrame  —  page ${pageNumber} of ${pageCount}`,
  })
  return ops
}

// ─── Canvas renderer ──────────────────────────────────────────────────────────

const CANVAS_FONTS = { serif: "'Fraunces', Georgia, serif", sans: "'Figtree', 'Inter', system-ui, sans-serif" }

/** Draws a page onto a 2D context. `scale` = pixels per mm. */
export function drawPage(ctx, kind, scale, opts) {
  const ops = layoutPage(kind, opts)
  ctx.save()
  ctx.fillStyle = PAPER.bg
  ctx.fillRect(0, 0, PAGE.w * scale, PAGE.h * scale)
  for (const op of ops) {
    if (op.type === 'line') {
      ctx.strokeStyle = op.color
      ctx.lineWidth = Math.max(1, op.lw * scale)
      ctx.beginPath()
      ctx.moveTo(op.x1 * scale, op.y1 * scale)
      ctx.lineTo(op.x2 * scale, op.y2 * scale)
      ctx.stroke()
    } else if (op.type === 'rect') {
      ctx.strokeStyle = op.stroke
      ctx.lineWidth = Math.max(1, op.lw * scale)
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(op.x * scale, op.y * scale, op.w * scale, op.h * scale, op.r * scale)
      else ctx.rect(op.x * scale, op.y * scale, op.w * scale, op.h * scale)
      ctx.stroke()
    } else if (op.type === 'circle') {
      ctx.beginPath()
      ctx.arc(op.cx * scale, op.cy * scale, op.r * scale, 0, Math.PI * 2)
      if (op.fill) { ctx.fillStyle = op.fill; ctx.fill() }
      if (op.stroke) { ctx.strokeStyle = op.stroke; ctx.lineWidth = Math.max(1, op.lw * scale); ctx.stroke() }
    } else if (op.type === 'text') {
      const px = (op.size * 0.3528) * scale // pt → mm → px
      ctx.font = `${op.style === 'italic' ? 'italic ' : ''}${op.weight === 'bold' ? '600 ' : '400 '}${px}px ${CANVAS_FONTS[op.font]}`
      ctx.fillStyle = op.color
      ctx.textAlign = op.align || 'left'
      ctx.textBaseline = 'alphabetic'
      ctx.fillText(op.text, op.x * scale, op.y * scale)
    }
  }
  ctx.restore()
}

// ─── PDF generator ────────────────────────────────────────────────────────────

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

/** Builds the printable two-page template as a jsPDF document (vector, A4). */
export async function buildTemplatePdf() {
  const { jsPDF } = await import('jspdf')
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' })
  doc.setProperties({ title: 'DayFrame — Daily Reflection Template', creator: 'MindMirror' })
  const kinds = ['template-1', 'template-2']
  kinds.forEach((kind, i) => {
    if (i > 0) doc.addPage()
    for (const op of layoutPage(kind, { pageNumber: i + 1, pageCount: kinds.length })) {
      if (op.type === 'line') {
        doc.setDrawColor(...hexToRgb(op.color)); doc.setLineWidth(op.lw)
        doc.line(op.x1, op.y1, op.x2, op.y2)
      } else if (op.type === 'rect') {
        doc.setDrawColor(...hexToRgb(op.stroke)); doc.setLineWidth(op.lw)
        doc.roundedRect(op.x, op.y, op.w, op.h, op.r, op.r, 'S')
      } else if (op.type === 'circle') {
        doc.setLineWidth(op.lw)
        if (op.stroke) doc.setDrawColor(...hexToRgb(op.stroke))
        if (op.fill) doc.setFillColor(...hexToRgb(op.fill))
        doc.circle(op.cx, op.cy, op.r, op.fill && op.stroke ? 'FD' : op.fill ? 'F' : 'S')
      } else if (op.type === 'text') {
        const font = op.font === 'serif' ? 'times' : 'helvetica'
        const style = op.weight === 'bold' && op.style === 'italic' ? 'bolditalic' : op.weight === 'bold' ? 'bold' : op.style === 'italic' ? 'italic' : 'normal'
        doc.setFont(font, style)
        doc.setFontSize(op.font === 'serif' ? op.size * 1.08 : op.size)
        doc.setTextColor(...hexToRgb(op.color))
        doc.text(op.text, op.x, op.y, { align: op.align || 'left' })
      }
    }
  })
  return doc
}

export async function downloadTemplatePdf() {
  const doc = await buildTemplatePdf()
  doc.save('DayFrame-daily-reflection-template.pdf')
}

export async function printTemplatePdf() {
  const doc = await buildTemplatePdf()
  doc.autoPrint()
  const url = doc.output('bloburl')
  const win = window.open(url, '_blank')
  if (!win) doc.save('DayFrame-daily-reflection-template.pdf') // popup blocked → fall back to download
}

// ─── Helpers shared by the UI ─────────────────────────────────────────────────

export function emptyContent() {
  return {
    date: '',
    highlights: '',
    activities: [],
    emotionalCheckIn: { morning: '', afternoon: '', evening: '', overall: '' },
    dayRating: null,
    positiveMoments: '',
    challenges: '',
    learnings: '',
    gratitude: [],
    tomorrowGoals: '',
    futureSelfNote: '',
    additionalText: '',
  }
}

export function sectionHasContent(content, key) {
  const v = content?.[key]
  if (key === 'emotionalCheckIn') return CHECKIN_PERIODS.some((p) => (v?.[p] || '').trim())
  if (Array.isArray(v)) return v.length > 0
  return Boolean((v || '').trim())
}

export const MARKER_RE = /(\[unreadable\]|\[\?[^\]]*?\?\])/gi

export function countMarkers(text = '') {
  return (String(text).match(MARKER_RE) || []).length
}

export function countContentMarkers(content) {
  if (!content) return 0
  let n = 0
  for (const s of SECTIONS) {
    const v = content[s.key]
    if (s.key === 'emotionalCheckIn') CHECKIN_PERIODS.forEach((p) => { n += countMarkers(v?.[p]) })
    else if (Array.isArray(v)) v.forEach((x) => { n += countMarkers(x) })
    else n += countMarkers(v)
  }
  return n + countMarkers(content.additionalText)
}

export function localTodayIso() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function userTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}
