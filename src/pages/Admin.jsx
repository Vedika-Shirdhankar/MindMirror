import { useEffect, useState } from 'react'
import { AlertTriangle, BookOpen, CheckCircle2, Loader2, ShieldCheck, Users, Video } from 'lucide-react'
import * as api from '../lib/api.js'

const fmt = (value) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))

export default function Admin() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = async () => {
    try { setError(''); setData((current) => current); setData((await api.getAdminOverview()).data) }
    catch (err) { setError(err.message || 'Could not load the admin overview.') }
  }
  useEffect(() => { load() }, [])

  const toggleSuspension = async (user) => {
    setBusyId(user._id)
    try { await api.setAdminUserSuspension(user._id, !user.isSuspended); await load() }
    catch (err) { setError(err.message || 'Could not update access.') }
    finally { setBusyId('') }
  }

  if (!data && !error) return <div className="p-10 text-sm text-text/60"><Loader2 className="inline mr-2 animate-spin" size={16} />Loading administration…</div>
  if (error && !data) return <div className="p-10 text-sm text-red-600">{error}</div>
  const { metrics, users, failedVideos } = data
  const cards = [
    [Users, 'Accounts', metrics.users, 'Registered people'],
    [BookOpen, 'Journal entries', metrics.journalEntries, 'Aggregate count only'],
    [Video, 'Completed videos', metrics.videos.completed, `${metrics.videos.failed} need attention`],
    [ShieldCheck, 'Queue', metrics.queue.ready ? 'Ready' : 'Fallback', metrics.queue.ready ? 'Redis processing enabled' : 'In-process processing'],
  ]

  return <div className="max-w-6xl mx-auto px-6 lg:px-10 pb-12">
    <div className="pt-5 mb-8">
      <p className="text-xs uppercase tracking-[0.2em] text-primary font-semibold">Private operations</p>
      <h1 className="font-display text-3xl text-text mt-2">Admin console</h1>
      <p className="text-sm text-text/60 mt-2 max-w-2xl">Operational data only. This console never displays journal text, summaries, video links, notes, or transcripts.</p>
    </div>
    {error && <div className="mb-5 rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{error}</div>}
    <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      {cards.map(([Icon, label, value, detail]) => <div key={label} className="rounded-2xl bg-white/70 border border-black/5 p-5 shadow-sm">
        <Icon size={18} className="text-primary mb-4" /><p className="text-2xl font-semibold text-text">{value}</p><p className="text-sm font-medium text-text mt-1">{label}</p><p className="text-xs text-text/50 mt-1">{detail}</p>
      </div>)}
    </div>
    <section className="rounded-2xl bg-white/75 border border-black/5 overflow-hidden mb-7">
      <div className="px-5 py-4 border-b border-black/5 flex items-center gap-2"><AlertTriangle size={17} className="text-amber-600" /><div><h2 className="font-semibold text-text">Failed video jobs</h2><p className="text-xs text-text/50">IDs and processing state only; users retain control of retrying private media.</p></div></div>
      {failedVideos.length === 0 ? <div className="p-6 text-sm text-text/60 flex gap-2 items-center"><CheckCircle2 size={17} className="text-emerald-600" />No failed video analyses.</div> : <div className="divide-y divide-black/5">{failedVideos.map(video => <div className="p-4 text-sm flex flex-wrap items-center justify-between gap-2" key={video._id}><div><p className="font-mono text-xs text-text/75">{video._id}</p><p className="text-xs text-text/50 mt-1">Submitted {fmt(video.createdAt)} · User {video.user}</p></div><span className="rounded-full bg-red-50 text-red-700 px-2.5 py-1 text-xs font-medium">Failed</span></div>)}</div>}
    </section>
    <section className="rounded-2xl bg-white/75 border border-black/5 overflow-hidden">
      <div className="px-5 py-4 border-b border-black/5"><h2 className="font-semibold text-text">Recent accounts</h2><p className="text-xs text-text/50 mt-1">Suspend access for safety or support. This does not reveal or alter private content.</p></div>
      <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-text/50 bg-black/[0.02]"><tr><th className="p-4 font-medium">Account</th><th className="p-4 font-medium">Joined</th><th className="p-4 font-medium">Access</th><th className="p-4"></th></tr></thead><tbody>{users.map(user => <tr key={user._id} className="border-t border-black/5"><td className="p-4"><p className="font-medium text-text">{user.name}</p><p className="text-xs text-text/50">{user.email} · {user.role}</p></td><td className="p-4 text-xs text-text/60">{fmt(user.createdAt)}</td><td className="p-4"><span className={`text-xs ${user.isSuspended ? 'text-red-700' : 'text-emerald-700'}`}>{user.isSuspended ? 'Suspended' : 'Active'}</span></td><td className="p-4 text-right">{user.role !== 'admin' && <button disabled={busyId === user._id} onClick={() => toggleSuspension(user)} className="text-xs font-medium text-primary disabled:opacity-50">{busyId === user._id ? 'Saving…' : user.isSuspended ? 'Restore access' : 'Suspend access'}</button>}</td></tr>)}</tbody></table></div>
    </section>
  </div>
}
