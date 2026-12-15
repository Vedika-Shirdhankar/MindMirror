// src/dayframe/components/PaperUpload.jsx
// Upload photos / scans / PDFs of a handwritten page, then rotate, straighten, crop and
// enhance each page before it goes into the same pipeline as tablet pages.

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  UploadCloud, RotateCcw, RotateCw, Crop, Wand2, Trash2, ChevronLeft, ChevronRight, Check, X, ImagePlus, Loader2,
} from 'lucide-react'
import { Button, Chip } from './ui.jsx'

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf'
const MAX_INPUT_BYTES = 25 * 1024 * 1024 // raw file the browser will read; output is re-encoded smaller
const SOURCE_MAX_SIDE = 2600
const OUTPUT_MAX_SIDE = 2000
const PREVIEW_MAX_SIDE = 1000

const ENHANCE_MODES = [
  { id: 'original', label: 'Original' },
  { id: 'auto', label: 'Auto' },
  { id: 'scan', label: 'Scan' },
  { id: 'bw', label: 'Ink only' },
]

let seq = 0
const newId = () => `pg${Date.now().toString(36)}${(seq++).toString(36)}`

// ─── decoding ─────────────────────────────────────────────────────────────────

function canvasFrom(source, w, h) {
  const scale = Math.min(1, SOURCE_MAX_SIDE / Math.max(w, h))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w * scale))
  c.height = Math.max(1, Math.round(h * scale))
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, 0, 0, c.width, c.height)
  return c
}

async function decodeImage(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
      const c = canvasFrom(bmp, bmp.width, bmp.height)
      bmp.close?.()
      return c
    } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image()
      i.onload = () => resolve(i)
      i.onerror = () => reject(new Error(`Couldn't open "${file.name}". Is it a JPG, PNG or WEBP image?`))
      i.src = url
    })
    return canvasFrom(img, img.naturalWidth, img.naturalHeight)
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function decodePdf(file, maxPages) {
  const pdfjs = await import('pdfjs-dist')
  const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const out = []
  for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
    const page = await doc.getPage(n)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: Math.min(3, 1800 / base.width) })
    const c = document.createElement('canvas')
    c.width = Math.round(viewport.width)
    c.height = Math.round(viewport.height)
    const ctx = c.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    await page.render({ canvasContext: ctx, viewport }).promise
    out.push(c)
  }
  return { canvases: out, total: doc.numPages }
}

// ─── processing pipeline ──────────────────────────────────────────────────────

function rotatedCanvas(src, totalDeg) {
  const rad = (totalDeg * Math.PI) / 180
  const sin = Math.abs(Math.sin(rad))
  const cos = Math.abs(Math.cos(rad))
  const w = Math.round(src.width * cos + src.height * sin)
  const h = Math.round(src.width * sin + src.height * cos)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.translate(w / 2, h / 2)
  ctx.rotate(rad)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, -src.width / 2, -src.height / 2)
  return c
}

function luminance(d, i) { return 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] }

function applyEnhancement(canvas, { mode, brightness, contrast }) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const { width: w, height: h } = canvas
  const img = ctx.getImageData(0, 0, w, h)
  const d = img.data

  if (mode === 'auto') {
    const hist = new Uint32Array(256)
    for (let i = 0; i < d.length; i += 4) hist[luminance(d, i) | 0]++
    const total = w * h
    let lo = 0; let hi = 255; let acc = 0
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > total * 0.01) { lo = v; break } }
    acc = 0
    for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > total * 0.01) { hi = v; break } }
    const range = Math.max(30, hi - lo)
    for (let i = 0; i < d.length; i += 4) {
      for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, ((d[i + k] - lo) * 255) / range))
    }
  } else if (mode === 'scan' || mode === 'bw') {
    // Flatten uneven lighting: divide by a blurred estimate of the paper background.
    const small = document.createElement('canvas')
    small.width = Math.max(1, Math.round(w / 24))
    small.height = Math.max(1, Math.round(h / 24))
    const sctx = small.getContext('2d')
    sctx.imageSmoothingQuality = 'high'
    sctx.filter = 'grayscale(1)'
    sctx.drawImage(canvas, 0, 0, small.width, small.height)
    const bgC = document.createElement('canvas')
    bgC.width = w; bgC.height = h
    const bctx = bgC.getContext('2d', { willReadFrequently: true })
    bctx.imageSmoothingQuality = 'high'
    bctx.filter = 'blur(6px)'
    bctx.drawImage(small, 0, 0, w, h)
    const bg = bctx.getImageData(0, 0, w, h).data
    for (let i = 0; i < d.length; i += 4) {
      const L = luminance(d, i)
      const B = Math.max(40, luminance(bg, i))
      let v = Math.min(255, (L / B) * 255 * 0.98)
      v = 255 * Math.pow(v / 255, mode === 'bw' ? 2.2 : 1.5) // deepen ink
      if (mode === 'bw') v = v > 200 ? 255 : v * 0.85
      d[i] = d[i + 1] = d[i + 2] = v
    }
  }

  if (brightness || contrast) {
    const b = brightness * 2.55
    const c = contrast * 2.55
    const f = (259 * (c + 255)) / (255 * (259 - c))
    for (let i = 0; i < d.length; i += 4) {
      for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, f * (d[i + k] - 128) + 128 + b))
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

/** Renders a page through rotate → crop → scale → enhance. */
function renderProcessed(page, maxSide, { skipCrop = false } = {}) {
  const r = rotatedCanvas(page.source, page.rotation + page.straighten)
  const crop = !skipCrop && page.crop ? page.crop : { x: 0, y: 0, w: 1, h: 1 }
  const sx = crop.x * r.width
  const sy = crop.y * r.height
  const sw = Math.max(1, crop.w * r.width)
  const sh = Math.max(1, crop.h * r.height)
  const scale = Math.min(1, maxSide / Math.max(sw, sh))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(sw * scale))
  out.height = Math.max(1, Math.round(sh * scale))
  const ctx = out.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(r, sx, sy, sw, sh, 0, 0, out.width, out.height)
  return applyEnhancement(out, page)
}

function toJpegFile(canvas, name) {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(new File([blob], name, { type: 'image/jpeg' })), 'image/jpeg', 0.88))
}

// ─── crop overlay ─────────────────────────────────────────────────────────────

function CropOverlay({ crop, onChange }) {
  const ref = useRef(null)
  const drag = useRef(null)

  const onDown = (handle) => (e) => {
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    drag.current = { handle, startX: e.clientX, startY: e.clientY, start: { ...crop } }
  }
  const onMove = (e) => {
    if (!drag.current) return
    const rect = ref.current.getBoundingClientRect()
    const dx = (e.clientX - drag.current.startX) / rect.width
    const dy = (e.clientY - drag.current.startY) / rect.height
    const s = drag.current.start
    let { x, y, w, h } = s
    const min = 0.08
    const hdl = drag.current.handle
    if (hdl === 'move') {
      x = Math.min(1 - w, Math.max(0, s.x + dx))
      y = Math.min(1 - h, Math.max(0, s.y + dy))
    } else {
      if (hdl.includes('l')) { x = Math.min(s.x + s.w - min, Math.max(0, s.x + dx)); w = s.x + s.w - x }
      if (hdl.includes('r')) { w = Math.min(1 - s.x, Math.max(min, s.w + dx)) }
      if (hdl.includes('t')) { y = Math.min(s.y + s.h - min, Math.max(0, s.y + dy)); h = s.y + s.h - y }
      if (hdl.includes('b')) { h = Math.min(1 - s.y, Math.max(min, s.h + dy)) }
    }
    onChange({ x, y, w, h })
  }
  const onUp = () => { drag.current = null }

  const pct = (v) => `${v * 100}%`
  const handles = ['tl', 'tr', 'bl', 'br']
  return (
    <div ref={ref} className="absolute inset-0 touch-none select-none" onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
      {/* dim outside crop */}
      <div className="absolute inset-0" style={{
        background: 'rgba(0,0,0,0.45)',
        clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${pct(crop.x)} ${pct(crop.y)},${pct(crop.x)} ${pct(crop.y + crop.h)},${pct(crop.x + crop.w)} ${pct(crop.y + crop.h)},${pct(crop.x + crop.w)} ${pct(crop.y)},${pct(crop.x)} ${pct(crop.y)})`,
      }} />
      <div
        className="absolute cursor-move"
        style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h), border: '2px solid #fff', boxShadow: '0 0 0 1px rgba(0,0,0,0.3)' }}
        onPointerDown={onDown('move')}
      >
        <div className="absolute inset-0 pointer-events-none" style={{
          backgroundImage: 'linear-gradient(to right, rgba(255,255,255,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.35) 1px, transparent 1px)',
          backgroundSize: '33.33% 33.33%',
        }} />
        {handles.map((hd) => (
          <div
            key={hd}
            onPointerDown={onDown(hd)}
            className="absolute w-6 h-6 rounded-full"
            style={{
              background: '#fff', boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
              left: hd.includes('l') ? -12 : undefined, right: hd.includes('r') ? -12 : undefined,
              top: hd.includes('t') ? -12 : undefined, bottom: hd.includes('b') ? -12 : undefined,
              cursor: hd === 'tl' || hd === 'br' ? 'nwse-resize' : 'nesw-resize',
            }}
          />
        ))}
      </div>
    </div>
  )
}

// ─── main component ──────────────────────────────────────────────────────────

export default function PaperUpload({ onDone, onCancel, busy = false, maxPages = 6 }) {
  const [pages, setPages] = useState([])
  const [sel, setSel] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [cropping, setCropping] = useState(false)
  const [draftCrop, setDraftCrop] = useState(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [thumbs, setThumbs] = useState({})
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef(null)

  const page = pages[sel]

  const addFiles = useCallback(async (fileList) => {
    setError('')
    const files = [...fileList]
    if (!files.length) return
    setLoading(true)
    const added = []
    try {
      for (const file of files) {
        if (pages.length + added.length >= maxPages) { setError(`You can add up to ${maxPages} pages per entry.`); break }
        const name = file.name || 'page'
        const type = (file.type || '').toLowerCase()
        const isPdf = type === 'application/pdf' || /\.pdf$/i.test(name)
        const isImg = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(type) || /\.(jpe?g|png|webp)$/i.test(name)
        if (!isPdf && !isImg) { setError(`"${name}" isn't supported. Please use JPG, PNG, WEBP or PDF.`); continue }
        if (file.size > MAX_INPUT_BYTES) { setError(`"${name}" is larger than 25 MB.`); continue }
        if (isPdf) {
          const { canvases, total } = await decodePdf(file, maxPages - pages.length - added.length)
          canvases.forEach((c, i) => added.push({ id: newId(), name: `${name} · p${i + 1}`, source: c }))
          if (total > canvases.length) setError(`Only the first ${canvases.length} page(s) of "${name}" were added (limit ${maxPages}).`)
        } else {
          added.push({ id: newId(), name, source: await decodeImage(file) })
        }
      }
    } catch (e) {
      setError(e.message || 'Could not read that file.')
    } finally {
      setLoading(false)
    }
    if (added.length) {
      const withDefaults = added.map((p) => ({ ...p, rotation: 0, straighten: 0, crop: null, mode: 'auto', brightness: 0, contrast: 0 }))
      setPages((prev) => [...prev, ...withDefaults])
      setSel(pages.length)
    }
  }, [pages.length, maxPages])

  const update = (patch) => setPages((prev) => prev.map((p, i) => (i === sel ? { ...p, ...patch } : p)))

  // Preview of the selected page
  useEffect(() => {
    if (!page) { setPreviewUrl(''); return undefined }
    let cancelled = false
    const t = setTimeout(() => {
      const c = renderProcessed(page, PREVIEW_MAX_SIDE, { skipCrop: cropping })
      if (!cancelled) setPreviewUrl(c.toDataURL('image/jpeg', 0.85))
    }, 60)
    return () => { cancelled = true; clearTimeout(t) }
  }, [page, cropping])

  // Thumbnails
  useEffect(() => {
    const next = {}
    pages.forEach((p) => { next[p.id] = renderProcessed(p, 160).toDataURL('image/jpeg', 0.7) })
    setThumbs(next)
  }, [pages])

  const startCrop = () => { setDraftCrop(page.crop || { x: 0.04, y: 0.04, w: 0.92, h: 0.92 }); setCropping(true) }
  const applyCrop = () => { update({ crop: draftCrop }); setCropping(false) }
  const rotate = (dir) => update({ rotation: (page.rotation + dir * 90 + 360) % 360, crop: null })

  const move = (dir) => {
    const j = sel + dir
    if (j < 0 || j >= pages.length) return
    setPages((prev) => { const n = [...prev]; [n[sel], n[j]] = [n[j], n[sel]]; return n })
    setSel(j)
  }
  const remove = () => {
    setPages((prev) => prev.filter((_, i) => i !== sel))
    setSel((s) => Math.max(0, s - 1))
    setCropping(false)
  }

  const finish = async () => {
    const files = []
    for (let i = 0; i < pages.length; i++) {
      files.push(await toJpegFile(renderProcessed(pages[i], OUTPUT_MAX_SIDE), `dayframe-page-${i + 1}.jpg`))
    }
    onDone?.(files)
  }

  // ── empty state: drop zone ────────────────────────────────────────────────
  if (!pages.length) {
    return (
      <div className="flex flex-col gap-4">
        <label
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); addFiles(e.dataTransfer.files) }}
          className="flex flex-col items-center justify-center gap-3 rounded-3xl px-6 py-16 text-center cursor-pointer transition-all"
          style={{
            border: `2px dashed ${dragOver ? 'var(--color-primary)' : 'var(--color-surface-border, rgba(0,0,0,0.12))'}`,
            background: dragOver ? 'color-mix(in srgb, var(--color-primary) 6%, transparent)' : 'rgba(255,253,248,0.6)',
          }}
        >
          {loading ? <Loader2 className="animate-spin" size={30} style={{ color: 'var(--color-primary)' }} /> : <UploadCloud size={34} style={{ color: 'var(--color-primary)' }} />}
          <div className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>{loading ? 'Opening your pages…' : 'Drop your journal pages here'}</div>
          <div className="text-sm max-w-sm" style={{ color: 'var(--color-text-muted)' }}>
            Take a photo or choose a scan. JPG, PNG, WEBP or PDF — up to {maxPages} pages. Flat, well-lit pages read best.
          </div>
          <span className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-2xl text-sm font-medium" style={{ background: 'var(--color-primary)', color: '#fff' }}>
            <ImagePlus size={15} /> Choose files
          </span>
          <input ref={inputRef} type="file" accept={ACCEPT} multiple className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
        </label>
        {error && <p className="text-xs text-center" style={{ color: '#B4413C' }}>{error}</p>}
        <div className="flex justify-end"><Button variant="ghost" onClick={onCancel}>Cancel</Button></div>
      </div>
    )
  }

  // ── editor ────────────────────────────────────────────────────────────────
  return (
    <div className="grid lg:grid-cols-[1fr_280px] gap-5">
      <div className="flex flex-col gap-3">
        <div className="relative mx-auto w-full flex items-center justify-center rounded-2xl overflow-hidden" style={{ background: '#2A2826', minHeight: 360 }}>
          {previewUrl && (
            <div className="relative" style={{ maxWidth: '100%' }}>
              <img src={previewUrl} alt={`Preview of page ${sel + 1}`} className="block max-h-[70vh] w-auto max-w-full" draggable={false} />
              {cropping && draftCrop && <CropOverlay crop={draftCrop} onChange={setDraftCrop} />}
            </div>
          )}
        </div>
        {/* thumbnails */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {pages.map((p, i) => (
            <button key={p.id} onClick={() => { setSel(i); setCropping(false) }} className="relative flex-shrink-0 rounded-lg overflow-hidden transition-all"
              style={{ outline: i === sel ? '2px solid var(--color-primary)' : '1px solid rgba(0,0,0,0.1)', outlineOffset: 1 }}>
              {thumbs[p.id] && <img src={thumbs[p.id]} alt={`Page ${i + 1}`} className="h-20 w-auto block" />}
              <span className="absolute bottom-1 left-1 text-[10px] px-1.5 rounded-full" style={{ background: 'rgba(0,0,0,0.6)', color: '#fff' }}>{i + 1}</span>
            </button>
          ))}
          {pages.length < maxPages && (
            <label className="flex-shrink-0 h-20 w-16 rounded-lg flex flex-col items-center justify-center gap-1 cursor-pointer text-[10px]"
              style={{ border: '1px dashed var(--color-surface-border, rgba(0,0,0,0.2))', color: 'var(--color-text-muted)' }}>
              {loading ? <Loader2 size={16} className="animate-spin" /> : <ImagePlus size={16} />} Add
              <input type="file" accept={ACCEPT} multiple className="sr-only" onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
            </label>
          )}
        </div>
      </div>

      {/* controls */}
      <div className="flex flex-col gap-4">
        <div className="text-xs truncate" style={{ color: 'var(--color-text-faint)' }}>Page {sel + 1} of {pages.length} · {page.name}</div>

        {cropping ? (
          <div className="flex flex-col gap-2">
            <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Drag the corners to frame just the journal page.</p>
            <div className="flex gap-2">
              <Button size="sm" onClick={applyCrop}><Check size={14} /> Apply crop</Button>
              <Button size="sm" variant="ghost" onClick={() => setCropping(false)}><X size={14} /> Cancel</Button>
            </div>
          </div>
        ) : (
          <>
            <div>
              <div className="text-[11px] uppercase tracking-wider mb-2" style={{ color: 'var(--color-text-faint)' }}>Orientation</div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="ghost" onClick={() => rotate(-1)}><RotateCcw size={14} /> Left</Button>
                <Button size="sm" variant="ghost" onClick={() => rotate(1)}><RotateCw size={14} /> Right</Button>
                <Button size="sm" variant="ghost" onClick={startCrop}><Crop size={14} /> {page.crop ? 'Adjust crop' : 'Crop'}</Button>
                {page.crop && <Button size="sm" variant="ghost" onClick={() => update({ crop: null })}>Reset crop</Button>}
              </div>
              <label className="block mt-3 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                Straighten <span className="tabular-nums">{page.straighten > 0 ? '+' : ''}{page.straighten}°</span>
                <input type="range" min={-15} max={15} step={0.5} value={page.straighten}
                  onChange={(e) => update({ straighten: Number(e.target.value), crop: null })} className="w-full mt-1" style={{ accentColor: 'var(--color-primary)' }} />
              </label>
            </div>

            <div>
              <div className="text-[11px] uppercase tracking-wider mb-2 flex items-center gap-1.5" style={{ color: 'var(--color-text-faint)' }}><Wand2 size={12} /> Enhance</div>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl" style={{ background: 'color-mix(in srgb, var(--color-text) 7%, transparent)' }}>
                {ENHANCE_MODES.map((m) => (
                  <button key={m.id} onClick={() => update({ mode: m.id })} className="text-[11px] py-1.5 rounded-lg transition-colors"
                    style={{ background: page.mode === m.id ? 'var(--color-bg)' : 'transparent', boxShadow: page.mode === m.id ? '0 1px 4px rgba(0,0,0,0.1)' : 'none', color: 'var(--color-text)' }}>
                    {m.label}
                  </button>
                ))}
              </div>
              {['brightness', 'contrast'].map((k) => (
                <label key={k} className="block mt-3 text-xs capitalize" style={{ color: 'var(--color-text-muted)' }}>
                  {k} <span className="tabular-nums">{page[k] > 0 ? '+' : ''}{page[k]}</span>
                  <input type="range" min={-50} max={50} value={page[k]} onChange={(e) => update({ [k]: Number(e.target.value) })} className="w-full mt-1" style={{ accentColor: 'var(--color-primary)' }} />
                </label>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="ghost" onClick={() => move(-1)} disabled={sel === 0}><ChevronLeft size={14} /> Earlier</Button>
              <Button size="sm" variant="ghost" onClick={() => move(1)} disabled={sel === pages.length - 1}>Later <ChevronRight size={14} /></Button>
              <Button size="sm" variant="danger" onClick={remove}><Trash2 size={14} /> Remove</Button>
            </div>
          </>
        )}

        {error && <p className="text-xs" style={{ color: '#B4413C' }}>{error}</p>}
        <div className="mt-auto flex flex-col gap-2 pt-2">
          <Chip tone="neutral">Pages are processed on your device before upload</Chip>
          <Button onClick={finish} disabled={busy || cropping || loading}>{busy ? 'Uploading…' : `Continue with ${pages.length} page${pages.length === 1 ? '' : 's'}`}</Button>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
        </div>
      </div>
    </div>
  )
}
