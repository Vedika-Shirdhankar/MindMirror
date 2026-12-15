// src/dayframe/components/HandwritingCanvas.jsx
// Stylus-first handwriting surface drawn on the DayFrame template.
// • perfect-freehand for pressure-sensitive, smoothed ink (works with stylus, touch and mouse)
// • strokes stored in millimetres → resolution-independent, crisp export at any size
// • pen / eraser, thickness, ink colour, undo / redo, clear page, multiple pages, PNG export
// • palm rejection: once a stylus is detected, finger touches scroll instead of drawing

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getStroke } from 'perfect-freehand'
import {
  PenLine, Eraser, Undo2, Redo2, Trash2, Plus, Download, ZoomIn, ZoomOut, Hand, X, ChevronLeft, ChevronRight,
} from 'lucide-react'
import { PAGE, drawPage, DEFAULT_TABLET_PAGES } from '../template.js'
import { Button } from './ui.jsx'

const DRAFT_KEY = 'mm_dayframe_tablet_draft_v1'
const EXPORT_PX_PER_MM = 1240 / PAGE.w // ≈150 dpi A4
const INKS = [
  { id: 'ink', color: '#2B2733', label: 'Ink' },
  { id: 'blue', color: '#1F4E8C', label: 'Blue' },
  { id: 'green', color: '#2F6F68', label: 'Green' },
]
const SIZES = [
  { id: 'fine', mm: 0.55, label: 'Fine' },
  { id: 'medium', mm: 0.85, label: 'Medium' },
  { id: 'bold', mm: 1.3, label: 'Bold' },
]

let idCounter = 0
const uid = () => `p${Date.now().toString(36)}${(idCounter++).toString(36)}`

function strokePath(points, { size, simulatePressure, last = true }) {
  const outline = getStroke(points, {
    size,
    thinning: 0.55,
    smoothing: 0.55,
    streamline: 0.45,
    simulatePressure,
    last,
    start: { taper: size * 2, cap: true },
    end: { taper: size * 2, cap: true },
  })
  if (!outline.length) return null
  const d = outline.reduce(
    (acc, [x0, y0], i, arr) => {
      const [x1, y1] = arr[(i + 1) % arr.length]
      acc.push(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2)
      return acc
    },
    ['M', ...outline[0], 'Q']
  )
  d.push('Z')
  return new Path2D(d.join(' '))
}

function paintStroke(ctx, stroke, scale) {
  const size = stroke.tool === 'eraser' ? stroke.size * 7 : stroke.size
  const path = strokePath(stroke.points, { size, simulatePressure: !stroke.pressure })
  if (!path) return
  ctx.save()
  ctx.scale(scale, scale)
  ctx.globalCompositeOperation = stroke.tool === 'eraser' ? 'destination-out' : 'source-over'
  ctx.fillStyle = stroke.tool === 'eraser' ? '#000' : stroke.color
  ctx.fill(path)
  ctx.restore()
}

function loadDraft() {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const d = JSON.parse(raw)
    if (!Array.isArray(d?.pages) || !d.pages.length) return null
    return d.pages.map((p) => ({ id: uid(), kind: p.kind, strokes: p.strokes || [] }))
  } catch {
    return null
  }
}

function saveDraft(pages) {
  try {
    const hasInk = pages.some((p) => p.strokes.length)
    if (!hasInk) { localStorage.removeItem(DRAFT_KEY); return }
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ pages: pages.map((p) => ({ kind: p.kind, strokes: p.strokes })) }))
  } catch {
    // storage full or unavailable — drafting continues in memory
  }
}

export function clearTabletDraft() {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* ignore */ }
}

/** Renders one page (template + ink) to a PNG blob at ~150 dpi. */
export async function renderPageToBlob(page, pageNumber, pageCount) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(PAGE.w * EXPORT_PX_PER_MM)
  canvas.height = Math.round(PAGE.h * EXPORT_PX_PER_MM)
  const ctx = canvas.getContext('2d')
  drawPage(ctx, page.kind, EXPORT_PX_PER_MM, { pageNumber, pageCount })
  const ink = document.createElement('canvas')
  ink.width = canvas.width
  ink.height = canvas.height
  const ictx = ink.getContext('2d')
  page.strokes.forEach((s) => paintStroke(ictx, s, EXPORT_PX_PER_MM))
  ctx.drawImage(ink, 0, 0)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
}

export default function HandwritingCanvas({ onDone, onCancel, busy = false }) {
  const [pages, setPages] = useState(() => loadDraft() || DEFAULT_TABLET_PAGES.map((kind) => ({ id: uid(), kind, strokes: [] })))
  const [current, setCurrent] = useState(0)
  const [tool, setTool] = useState('pen')
  const [sizeId, setSizeId] = useState('medium')
  const [inkId, setInkId] = useState('ink')
  const [zoom, setZoom] = useState(1)
  const [fingerDraws, setFingerDraws] = useState(true)
  const [restored] = useState(() => Boolean(loadDraft()))
  const [history, setHistory] = useState({}) // pageId → { undo: Stroke[][], redo: Stroke[][] }
  const [error, setError] = useState('')

  const wrapRef = useRef(null)
  const bgRef = useRef(null)
  const inkRef = useRef(null)
  const committedRef = useRef(null) // offscreen canvas holding committed ink
  const liveRef = useRef(null)      // stroke in progress
  const scaleRef = useRef(1)
  const penSeenRef = useRef(false)

  const page = pages[current]
  const size = SIZES.find((s) => s.id === sizeId).mm
  const color = INKS.find((i) => i.id === inkId).color
  const hist = history[page?.id] || { undo: [], redo: [] }

  // ── persistence ────────────────────────────────────────────────────────────
  useEffect(() => { const t = setTimeout(() => saveDraft(pages), 400); return () => clearTimeout(t) }, [pages])

  // ── rendering ──────────────────────────────────────────────────────────────
  const renderBackground = useCallback(() => {
    const bg = bgRef.current
    if (!bg || !page) return
    const ctx = bg.getContext('2d')
    ctx.clearRect(0, 0, bg.width, bg.height)
    drawPage(ctx, page.kind, scaleRef.current, { pageNumber: current + 1, pageCount: pages.length })
  }, [page, current, pages.length])

  const renderCommitted = useCallback(() => {
    const ink = inkRef.current
    if (!ink || !page) return
    let off = committedRef.current
    if (!off) { off = document.createElement('canvas'); committedRef.current = off }
    off.width = ink.width
    off.height = ink.height
    const octx = off.getContext('2d')
    octx.clearRect(0, 0, off.width, off.height)
    page.strokes.forEach((s) => paintStroke(octx, s, scaleRef.current))
    const ctx = ink.getContext('2d')
    ctx.clearRect(0, 0, ink.width, ink.height)
    ctx.drawImage(off, 0, 0)
  }, [page])

  const renderLive = useCallback(() => {
    const ink = inkRef.current
    if (!ink) return
    const ctx = ink.getContext('2d')
    ctx.clearRect(0, 0, ink.width, ink.height)
    if (committedRef.current) ctx.drawImage(committedRef.current, 0, 0)
    // destination-out (eraser) on this canvas erases the committed ink drawn just above
    if (liveRef.current) paintStroke(ctx, liveRef.current, scaleRef.current)
  }, [])

  const resize = useCallback(() => {
    const wrap = wrapRef.current
    if (!wrap || !bgRef.current || !inkRef.current) return
    const cssW = Math.min(wrap.clientWidth, 900) * zoom
    const cssH = cssW * (PAGE.h / PAGE.w)
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5)
    scaleRef.current = (cssW * dpr) / PAGE.w
    for (const c of [bgRef.current, inkRef.current]) {
      c.width = Math.round(cssW * dpr)
      c.height = Math.round(cssH * dpr)
      c.style.width = `${cssW}px`
      c.style.height = `${cssH}px`
    }
    renderBackground()
    renderCommitted()
  }, [zoom, renderBackground, renderCommitted])

  useEffect(() => {
    resize()
    const ro = new ResizeObserver(() => resize())
    if (wrapRef.current) ro.observe(wrapRef.current)
    document.fonts?.ready?.then(() => renderBackground())
    return () => ro.disconnect()
  }, [resize, renderBackground])

  useEffect(() => { renderBackground(); renderCommitted() }, [current, page?.strokes, renderBackground, renderCommitted])

  // ── editing ────────────────────────────────────────────────────────────────
  const commitStrokes = useCallback((pageId, updater) => {
    const target = pages.find((p) => p.id === pageId)
    if (!target) return
    const before = target.strokes
    const after = updater(before)
    if (after === before) return
    setHistory((h) => {
      const ph = h[pageId] || { undo: [], redo: [] }
      return { ...h, [pageId]: { undo: [...ph.undo.slice(-60), before], redo: [] } }
    })
    setPages((prev) => prev.map((p) => (p.id === pageId ? { ...p, strokes: after } : p)))
  }, [pages])

  const undo = useCallback(() => {
    if (!page) return
    const ph = history[page.id]
    if (!ph?.undo.length) return
    const prevStrokes = ph.undo[ph.undo.length - 1]
    setHistory((h) => ({ ...h, [page.id]: { undo: ph.undo.slice(0, -1), redo: [...ph.redo, page.strokes] } }))
    setPages((p) => p.map((pg) => (pg.id === page.id ? { ...pg, strokes: prevStrokes } : pg)))
  }, [history, page])

  const redo = useCallback(() => {
    if (!page) return
    const ph = history[page.id]
    if (!ph?.redo.length) return
    const nextStrokes = ph.redo[ph.redo.length - 1]
    setHistory((h) => ({ ...h, [page.id]: { undo: [...ph.undo, page.strokes], redo: ph.redo.slice(0, -1) } }))
    setPages((p) => p.map((pg) => (pg.id === page.id ? { ...pg, strokes: nextStrokes } : pg)))
  }, [history, page])

  useEffect(() => {
    const onKey = (e) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      if (e.shiftKey) redo(); else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  // ── pointer input ──────────────────────────────────────────────────────────
  const toMm = (e) => {
    const rect = inkRef.current.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * PAGE.w
    const y = ((e.clientY - rect.top) / rect.height) * PAGE.h
    const p = e.pointerType === 'pen' ? (e.pressure || 0.5) : 0.5
    return [Math.round(x * 100) / 100, Math.round(y * 100) / 100, Math.round(p * 100) / 100]
  }

  const shouldIgnore = (e) => {
    if (e.pointerType === 'pen') penSeenRef.current = true
    if (e.pointerType === 'touch' && (penSeenRef.current || !fingerDraws)) return true // palm rejection
    if (e.pointerType === 'mouse' && e.button !== 0) return true
    return false
  }

  const onPointerDown = (e) => {
    if (busy || shouldIgnore(e)) return
    e.preventDefault()
    inkRef.current.setPointerCapture(e.pointerId)
    liveRef.current = { tool, size, color, pressure: e.pointerType === 'pen', points: [toMm(e)], pointerId: e.pointerId }
    renderLive()
  }

  const onPointerMove = (e) => {
    const live = liveRef.current
    if (!live || live.pointerId !== e.pointerId) return
    e.preventDefault()
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e]
    for (const ev of (events.length ? events : [e])) live.points.push(toMm(ev))
    renderLive()
  }

  const onPointerUp = (e) => {
    const live = liveRef.current
    if (!live || live.pointerId !== e.pointerId) return
    liveRef.current = null
    const { pointerId: _omit, ...stroke } = live
    if (stroke.points.length === 1) stroke.points.push([stroke.points[0][0] + 0.05, stroke.points[0][1] + 0.05, stroke.points[0][2]])
    commitStrokes(page.id, (s) => [...s, stroke])
  }

  // ── pages ──────────────────────────────────────────────────────────────────
  const addPage = () => {
    setPages((p) => [...p, { id: uid(), kind: 'lined', strokes: [] }])
    setCurrent(pages.length)
  }
  const removePage = (idx) => {
    if (pages.length <= 1) return
    if (pages[idx].strokes.length && !window.confirm('Remove this page and its writing?')) return
    setPages((p) => p.filter((_, i) => i !== idx))
    setCurrent((c) => Math.max(0, c >= idx ? c - 1 : c))
  }
  const clearPage = () => {
    if (!page.strokes.length) return
    if (!window.confirm('Clear everything written on this page? You can undo this.')) return
    commitStrokes(page.id, () => [])
  }

  const downloadCurrent = async () => {
    const blob = await renderPageToBlob(page, current + 1, pages.length)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `DayFrame-page-${current + 1}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 2000)
  }

  const finish = async () => {
    setError('')
    const inked = pages.map((p, i) => ({ p, i })).filter(({ p }) => p.strokes.some((s) => s.tool === 'pen'))
    if (!inked.length) { setError('Write something on the page first.'); return }
    const blobs = []
    for (const { p, i } of inked) {
      const blob = await renderPageToBlob(p, i + 1, pages.length)
      blobs.push(new File([blob], `dayframe-tablet-page-${i + 1}.png`, { type: 'image/png' }))
    }
    onDone?.(blobs)
  }

  const inkedCount = useMemo(() => pages.filter((p) => p.strokes.some((s) => s.tool === 'pen')).length, [pages])

  if (!page) return null

  const toolBtn = (active) => ({
    background: active ? 'var(--color-primary)' : 'transparent',
    color: active ? '#fff' : 'var(--color-text-muted)',
  })

  return (
    <div className="flex flex-col gap-4">
      {restored && (
        <div className="text-xs px-4 py-2 rounded-2xl" style={{ background: 'color-mix(in srgb, var(--color-primary) 8%, transparent)', color: 'var(--color-text-muted)' }}>
          We restored the page you were writing earlier on this device.
        </div>
      )}

      {/* Toolbar */}
      <div
        className="sticky top-2 z-10 flex flex-wrap items-center gap-2 p-2 rounded-2xl"
        style={{ background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.06))', boxShadow: '0 8px 28px rgba(0,0,0,0.07)' }}
        role="toolbar"
        aria-label="Handwriting tools"
      >
        <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: 'color-mix(in srgb, var(--color-text) 7%, transparent)' }}>
          <button className="p-2 rounded-lg transition-colors" style={toolBtn(tool === 'pen')} onClick={() => setTool('pen')} aria-pressed={tool === 'pen'} title="Pen"><PenLine size={16} /></button>
          <button className="p-2 rounded-lg transition-colors" style={toolBtn(tool === 'eraser')} onClick={() => setTool('eraser')} aria-pressed={tool === 'eraser'} title="Eraser"><Eraser size={16} /></button>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl" style={{ background: 'color-mix(in srgb, var(--color-text) 7%, transparent)' }} aria-label="Pen thickness">
          {SIZES.map((s) => (
            <button key={s.id} onClick={() => setSizeId(s.id)} title={s.label} aria-pressed={sizeId === s.id}
              className="w-9 h-9 rounded-lg flex items-center justify-center transition-colors"
              style={{ background: sizeId === s.id ? 'var(--color-bg)' : 'transparent', boxShadow: sizeId === s.id ? '0 1px 4px rgba(0,0,0,0.12)' : 'none' }}>
              <span className="rounded-full" style={{ width: s.mm * 7, height: s.mm * 7, background: color }} />
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 px-1" aria-label="Ink colour">
          {INKS.map((i) => (
            <button key={i.id} onClick={() => { setInkId(i.id); setTool('pen') }} title={i.label} aria-pressed={inkId === i.id}
              className="w-6 h-6 rounded-full transition-transform hover:scale-110"
              style={{ background: i.color, outline: inkId === i.id ? '2px solid var(--color-primary)' : 'none', outlineOffset: 2 }} />
          ))}
        </div>

        <div className="w-px h-7 mx-1" style={{ background: 'rgba(0,0,0,0.08)' }} />

        <button className="p-2 rounded-lg disabled:opacity-30" onClick={undo} disabled={!hist.undo.length} title="Undo (Ctrl+Z)"><Undo2 size={16} /></button>
        <button className="p-2 rounded-lg disabled:opacity-30" onClick={redo} disabled={!hist.redo.length} title="Redo (Ctrl+Shift+Z)"><Redo2 size={16} /></button>
        <button className="p-2 rounded-lg disabled:opacity-30" onClick={clearPage} disabled={!page.strokes.length} title="Clear page"><Trash2 size={16} /></button>

        <div className="w-px h-7 mx-1" style={{ background: 'rgba(0,0,0,0.08)' }} />

        <button className="p-2 rounded-lg disabled:opacity-30" onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.25) * 100) / 100))} disabled={zoom <= 1} title="Zoom out"><ZoomOut size={16} /></button>
        <span className="text-xs w-10 text-center tabular-nums" style={{ color: 'var(--color-text-faint)' }}>{Math.round(zoom * 100)}%</span>
        <button className="p-2 rounded-lg disabled:opacity-30" onClick={() => setZoom((z) => Math.min(2, z + 0.25))} disabled={zoom >= 2} title="Zoom in"><ZoomIn size={16} /></button>

        <button
          className="ml-auto flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg"
          style={{ background: fingerDraws ? 'transparent' : 'color-mix(in srgb, var(--color-text) 7%, transparent)', color: 'var(--color-text-muted)' }}
          onClick={() => setFingerDraws((v) => !v)}
          title="When off, fingers scroll and only a stylus or mouse writes"
        >
          <Hand size={14} /> {fingerDraws ? 'Finger writes' : 'Stylus only'}
        </button>
        <button className="p-2 rounded-lg" onClick={downloadCurrent} title="Download this page as PNG"><Download size={16} /></button>
      </div>

      {/* Page tabs */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {pages.map((p, i) => (
          <div key={p.id} className="flex items-center">
            <button
              onClick={() => setCurrent(i)}
              className="text-xs px-3 py-1.5 rounded-full whitespace-nowrap transition-colors"
              style={{
                background: i === current ? 'var(--color-primary)' : 'color-mix(in srgb, var(--color-text) 7%, transparent)',
                color: i === current ? '#fff' : 'var(--color-text-muted)',
              }}
            >
              Page {i + 1}{p.kind === 'lined' ? ' · extra' : ''}{p.strokes.length ? ' ✎' : ''}
            </button>
            {pages.length > 1 && i >= 2 && (
              <button onClick={() => removePage(i)} className="ml-0.5 p-1 rounded-full hover:bg-black/5" aria-label={`Remove page ${i + 1}`}><X size={12} /></button>
            )}
          </div>
        ))}
        {pages.length < 6 && (
          <button onClick={addPage} className="text-xs px-3 py-1.5 rounded-full flex items-center gap-1" style={{ border: '1px dashed var(--color-surface-border, rgba(0,0,0,0.15))', color: 'var(--color-text-muted)' }}>
            <Plus size={12} /> Extra page
          </button>
        )}
      </div>

      {/* Writing surface */}
      <div ref={wrapRef} className="w-full overflow-auto rounded-2xl" style={{ maxHeight: zoom > 1 ? '78vh' : undefined }}>
        <div className="relative mx-auto" style={{ width: 'fit-content', boxShadow: '0 10px 40px rgba(60,40,30,0.12)', borderRadius: 6 }}>
          <canvas ref={bgRef} className="block rounded-md" aria-hidden="true" />
          <canvas
            ref={inkRef}
            className="absolute inset-0 block rounded-md"
            style={{ touchAction: fingerDraws && !penSeenRef.current ? 'none' : 'pan-x pan-y', cursor: tool === 'eraser' ? 'cell' : 'crosshair' }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onContextMenu={(e) => e.preventDefault()}
            aria-label={`Handwriting page ${current + 1}`}
            role="img"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <button className="p-2 rounded-full disabled:opacity-30" onClick={() => setCurrent((c) => c - 1)} disabled={current === 0} aria-label="Previous page"><ChevronLeft size={18} /></button>
          <span className="text-xs" style={{ color: 'var(--color-text-faint)' }}>Page {current + 1} of {pages.length}</span>
          <button className="p-2 rounded-full disabled:opacity-30" onClick={() => setCurrent((c) => c + 1)} disabled={current === pages.length - 1} aria-label="Next page"><ChevronRight size={18} /></button>
        </div>
        {error && <span className="text-xs" style={{ color: '#B4413C' }}>{error}</span>}
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button onClick={finish} disabled={busy || !inkedCount}>
            {busy ? 'Uploading…' : `Continue with ${inkedCount || ''} page${inkedCount === 1 ? '' : 's'}`}
          </Button>
        </div>
      </div>
    </div>
  )
}
