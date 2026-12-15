// src/memory/MemoryGraph.jsx — interactive Memory Graph (React Flow)
// Layout is meaningful, not a hairball: memories sit on a timeline (x = date),
// topics float above the memories they connect, activities below, chapters on top.
import { useEffect, useMemo, useState } from 'react'
import { ReactFlow, Background, Controls, MiniMap, Handle, Position } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Loader2, Network, Target, Trophy, Hash, Activity, BookMarked } from 'lucide-react'
import { memoryApi } from '../lib/api.js'
import { Card, Chip, EmptyState, SourceChip, SOURCE_META, shortDate, useOpenMemory } from './MemoryShared.jsx'

const ROW = { chapter: 0, topic: 110, memory: 250, activity: 480 }
const KIND_ICON = { goal: Target, milestone: Trophy }

function MemoryNode({ data, selected }) {
  const color = SOURCE_META[data.sourceType]?.color || '#7F77DD'
  const Icon = KIND_ICON[data.kind]
  return (
    <div className="rounded-2xl px-3 py-2 w-44 text-left" style={{ background: 'var(--color-bg)', border: `1.5px solid ${selected ? 'var(--color-primary)' : `${color}55`}`, boxShadow: selected ? '0 8px 24px rgba(0,0,0,0.15)' : '0 2px 8px rgba(0,0,0,0.06)' }}>
      <Handle type="target" position={Position.Top} style={{ opacity: 0 }} />
      <div className="flex items-center gap-1 text-[10px] mb-0.5" style={{ color }}>
        <span className="w-1.5 h-1.5 rounded-full" style={{ background: color }} /> {shortDate(data.date)} {Icon && <Icon size={10} className="ml-auto" />}
      </div>
      <div className="text-[11px] leading-snug line-clamp-2" style={{ color: 'var(--color-text)' }}>{data.label}</div>
      <Handle type="source" position={Position.Bottom} style={{ opacity: 0 }} />
    </div>
  )
}

function TagNode({ data, selected }) {
  const styles = {
    topic: { icon: Hash, bg: 'color-mix(in srgb, var(--color-primary) 14%, var(--color-bg))', fg: 'var(--color-primary)' },
    activity: { icon: Activity, bg: 'color-mix(in srgb, var(--color-accent) 18%, var(--color-bg))', fg: 'var(--color-text)' },
    chapter: { icon: BookMarked, bg: `${data.color || '#7F77DD'}22`, fg: data.color || '#7F77DD' },
  }[data.type]
  const Icon = styles.icon
  return (
    <div className="rounded-full px-3 py-1.5 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap" style={{ background: styles.bg, color: styles.fg, outline: selected ? '2px solid var(--color-primary)' : 'none' }}>
      <Handle type="target" position={Position.Bottom} style={{ opacity: 0 }} />
      <Icon size={12} /> <span className="capitalize">{data.label}</span> <span className="opacity-60">{data.count}</span>
      <Handle type="source" position={Position.Top} style={{ opacity: 0 }} />
    </div>
  )
}
function MonthNode({ data }) {
  return <div className="text-[10px] uppercase tracking-[0.16em] w-44 pl-1" style={{ color: 'var(--color-text-faint)' }}>{data.label}</div>
}
const nodeTypes = { memory: MemoryNode, tag: TagNode, month: MonthNode }

function layout(graph) {
  const memories = graph.nodes.filter((n) => n.type === 'memory').sort((a, b) => a.date.localeCompare(b.date))
  const pos = new Map()
  // Month columns: memories of the same month stack vertically, months run left → right.
  const COL = 210
  const months = [...new Set(memories.map((m) => m.date.slice(0, 7)))]
  const stackIndex = new Map()
  memories.forEach((m) => {
    const col = months.indexOf(m.date.slice(0, 7))
    const k = stackIndex.get(col) || 0
    stackIndex.set(col, k + 1)
    pos.set(m.id, { x: col * COL, y: ROW.memory + k * 78 })
  })
  const maxStack = Math.max(1, ...stackIndex.values())
  ROW.activity = ROW.memory + maxStack * 78 + 60
  const neighbours = new Map()
  graph.edges.forEach((e) => {
    if (!neighbours.has(e.source)) neighbours.set(e.source, []); neighbours.get(e.source).push(e.target)
    if (!neighbours.has(e.target)) neighbours.set(e.target, []); neighbours.get(e.target).push(e.source)
  })
  for (const type of ['topic', 'activity', 'chapter']) {
    const tags = graph.nodes.filter((n) => n.type === type).map((n) => {
      const xs = (neighbours.get(n.id) || []).map((id) => pos.get(id)?.x).filter((x) => x != null)
      return { n, x: xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0 }
    }).sort((a, b) => a.x - b.x)
    let lastX = -Infinity
    tags.forEach(({ n, x }, i) => {
      const nx = Math.max(x, lastX + 160)
      lastX = nx
      pos.set(n.id, { x: nx, y: ROW[type] + (type === 'chapter' ? 0 : (i % 2) * 40) })
    })
  }
  const nodes = graph.nodes.map((n) => ({ id: n.id, type: n.type === 'memory' ? 'memory' : 'tag', position: pos.get(n.id) || { x: 0, y: 0 }, data: { ...n } }))
  months.forEach((mo, i) => nodes.push({
    id: `month:${mo}`, type: 'month', position: { x: i * COL, y: ROW.memory - 34 }, selectable: false, draggable: false,
    data: { label: new Date(`${mo}-15T12:00:00`).toLocaleDateString(undefined, { month: 'short', year: 'numeric' }) },
  }))
  const edges = graph.edges.map((e) => ({
    id: e.id, source: e.source, target: e.target,
    style: e.kind === 'similar'
      ? { stroke: 'var(--color-primary)', strokeWidth: 1.5, strokeDasharray: '4 4' }
      : { stroke: 'color-mix(in srgb, var(--color-text) 18%, transparent)', strokeWidth: 1 },
    animated: false,
  }))
  return { nodes, edges }
}

export default function MemoryGraph() {
  const openMemory = useOpenMemory()
  const [filters, setFilters] = useState({ from: '', to: '', category: '', sourceType: '' })
  const [graph, setGraph] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState(null)

  useEffect(() => {
    let alive = true
    setLoading(true); setError('')
    memoryApi.graph(filters).then((g) => { if (alive) { setGraph(g); setSelected(null) } }).catch((e) => alive && setError(e.message)).finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [filters])

  const flow = useMemo(() => (graph ? layout(graph) : { nodes: [], edges: [] }), [graph])
  const connected = useMemo(() => {
    if (!selected || !graph) return []
    const ids = new Set(graph.edges.filter((e) => e.source === selected.id || e.target === selected.id).map((e) => (e.source === selected.id ? e.target : e.source)))
    return graph.nodes.filter((n) => ids.has(n.id))
  }, [selected, graph])

  const field = { background: 'var(--color-bg)', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.1))', color: 'var(--color-text)' }
  const memoryCount = graph?.nodes.filter((n) => n.type === 'memory').length || 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs" style={{ color: 'var(--color-text-muted)' }}>From<input type="date" value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} className="block mt-1 px-3 py-1.5 rounded-xl text-sm" style={field} /></label>
        <label className="text-xs" style={{ color: 'var(--color-text-muted)' }}>To<input type="date" value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} className="block mt-1 px-3 py-1.5 rounded-xl text-sm" style={field} /></label>
        <label className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Topic
          <select value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))} className="block mt-1 px-3 py-1.5 rounded-xl text-sm capitalize" style={field}>
            <option value="">All topics</option>
            {(graph?.filters.categories || []).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="text-xs" style={{ color: 'var(--color-text-muted)' }}>Source
          <select value={filters.sourceType} onChange={(e) => setFilters((f) => ({ ...f, sourceType: e.target.value }))} className="block mt-1 px-3 py-1.5 rounded-xl text-sm" style={field}>
            <option value="">All sources</option>
            {Object.entries(SOURCE_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </select>
        </label>
        {(filters.from || filters.to || filters.category || filters.sourceType) && <button onClick={() => setFilters({ from: '', to: '', category: '', sourceType: '' })} className="text-xs underline pb-2" style={{ color: 'var(--color-text-muted)' }}>Clear</button>}
        <div className="ml-auto flex flex-wrap gap-2 text-[11px] pb-1" style={{ color: 'var(--color-text-faint)' }}>
          <span className="flex items-center gap-1"><Target size={11} /> goal</span><span className="flex items-center gap-1"><Trophy size={11} /> milestone</span>
          <span className="flex items-center gap-1"><span className="w-4 border-t border-dashed" style={{ borderColor: 'var(--color-primary)' }} /> very similar</span>
        </div>
      </div>
      {error && <p className="text-sm" style={{ color: '#B4413C' }}>{error}</p>}

      <div className="grid lg:grid-cols-[minmax(0,1fr)_280px] gap-4">
        <div className="relative rounded-3xl overflow-hidden" style={{ height: 560, background: 'color-mix(in srgb, var(--color-text) 3%, var(--color-bg))', border: '1px solid var(--color-surface-border, rgba(0,0,0,0.06))' }}>
          {loading && <div className="absolute inset-0 z-10 flex items-center justify-center"><Loader2 className="animate-spin" size={20} /></div>}
          {!loading && memoryCount === 0 ? (
            <div className="h-full flex items-center justify-center p-6"><EmptyState icon={Network} title="No memories here" body="Try a wider date range or a different topic." /></div>
          ) : (
            <ReactFlow
              nodes={flow.nodes} edges={flow.edges} nodeTypes={nodeTypes}
              fitView fitViewOptions={{ padding: 0.12, minZoom: 0.6, maxZoom: 1.1 }} minZoom={0.2} maxZoom={2}
              nodesDraggable nodesConnectable={false} elementsSelectable
              onNodeClick={(_, n) => n.type !== 'month' && setSelected(n.data)}
              onPaneClick={() => setSelected(null)}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={24} size={1} color="rgba(127,127,127,0.25)" />
              <Controls showInteractive={false} position="bottom-left" />
              <MiniMap pannable zoomable nodeColor={(n) => (n.type === 'memory' ? (SOURCE_META[n.data.sourceType]?.color || '#999') : '#bbb')} style={{ background: 'var(--color-bg)' }} />
            </ReactFlow>
          )}
        </div>

        <Card className="p-5 h-fit lg:sticky lg:top-20">
          {!selected ? (
            <div className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
              <div className="font-serif text-lg mb-2" style={{ color: 'var(--color-text)' }}>Explore</div>
              Drag to pan, scroll to zoom, click a node to see what it connects to. {graph?.truncated && <span className="block mt-2 text-xs">Showing the latest {memoryCount} memories — narrow the dates to see older ones.</span>}
            </div>
          ) : selected.type === 'memory' ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2"><SourceChip type={selected.sourceType} />{selected.kind !== 'entry' && <Chip tone={selected.kind === 'milestone' ? 'ok' : 'primary'}>{selected.kind}</Chip>}</div>
              <div className="font-serif text-lg" style={{ color: 'var(--color-text)' }}>{shortDate(selected.date)}</div>
              <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>{selected.label}</p>
              <button onClick={() => openMemory(selected.memory.sourceType, selected.memory.sourceId)} className="text-sm font-medium self-start" style={{ color: 'var(--color-primary)' }}>Open memory →</button>
              {connected.length > 0 && <div className="text-xs" style={{ color: 'var(--color-text-faint)' }}>Connected to: {connected.map((n) => (n.type === 'memory' ? shortDate(n.date) : n.label)).join(', ')}</div>}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--color-text-faint)' }}>{selected.type}</div>
              <div className="font-serif text-lg capitalize" style={{ color: 'var(--color-text)' }}>{selected.label}</div>
              <div className="flex flex-col gap-1 mt-1 max-h-72 overflow-y-auto">
                {connected.filter((n) => n.type === 'memory').sort((a, b) => a.date.localeCompare(b.date)).map((n) => (
                  <button key={n.id} onClick={() => openMemory(n.memory.sourceType, n.memory.sourceId)} className="text-left text-xs p-2 rounded-lg hover:bg-black/[0.03]">
                    <span style={{ color: 'var(--color-text)' }}>{shortDate(n.date)}</span> <span style={{ color: 'var(--color-text-muted)' }}>· {n.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
