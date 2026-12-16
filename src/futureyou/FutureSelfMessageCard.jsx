// src/futureyou/FutureSelfMessageCard.jsx — "Message to Future Self" (record, view, replace, delete).
// Moved unchanged from Settings to Future You → Letters (owner's decision 2026-12-15).
// Same API and the same single FutureSelfMessage as before; no AI involved.
import { useState, useEffect } from 'react'
import * as api from '../lib/api.js'
import { useAuth } from '../lib/AuthContext.jsx'
import { Trash2, Video, Mic, Type, Sparkles, RefreshCw, Plus, X } from 'lucide-react'
import FutureSelfRecorder from '../components/FutureSelfRecorder.jsx'

export default function FutureSelfMessageCard() {
  const { user, setUser } = useAuth()
  const [error, setError] = useState('')
  const [futureSelfMessage, setFutureSelfMessage] = useState(null)
  const [loadingFutureSelf, setLoadingFutureSelf] = useState(true)
  const [showRecorderModal, setShowRecorderModal] = useState(false)
  const [deletingMessage, setDeletingMessage] = useState(false)

  useEffect(() => {
    api.getFutureSelfMessage()
      .then(msg => setFutureSelfMessage(msg))
      .catch(err => console.warn('Could not load future-self message:', err.message))
      .finally(() => setLoadingFutureSelf(false))
  }, [])

  async function handleDeleteFutureSelf() {
    setDeletingMessage(true)
    try {
      await api.deleteFutureSelfMessage()
      setFutureSelfMessage(null)
      if (user) {
        setUser({
          ...user,
          supportPreferences: {
            ...user.supportPreferences,
            futureSelfMessageStatus: 'not_created',
          },
        })
      }
    } catch (err) {
      setError(err.message || 'Failed to delete message.')
    } finally {
      setDeletingMessage(false)
    }
  }

  return (
    <>
      {error && (
        <p className="text-xs mb-2 px-1" style={{ color: '#f09595' }}>{error}</p>
      )}
        {/* ── Future-Self Grounding Message ─────────────────── */}
        <section className="rounded-2xl p-5 mb-4"
          style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)' }}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-xl flex items-center justify-center"
                style={{ background: 'rgba(139,130,236,0.15)' }}>
                <Sparkles size={13} style={{ color: 'var(--color-primary)' }} />
              </div>
              <h2 className="text-sm font-semibold" style={{ color: 'var(--color-text)' }}>
                Message to Future Self
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setShowRecorderModal(true)}
              className="text-xs px-3 py-1.5 rounded-lg bg-primary text-white font-medium flex items-center gap-1.5 shadow-sm hover:opacity-90 transition-opacity"
            >
              {futureSelfMessage ? <><RefreshCw size={12} /> Replace Message</> : <><Plus size={12} /> Record Message</>}
            </button>
          </div>

          <p className="text-xs mb-3 leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
            A private message recorded when you were feeling okay, surfaced during moments of distress as a grounding anchor.
          </p>

          {loadingFutureSelf ? (
            <div className="p-4 rounded-xl bg-surface-border/10 text-center text-xs text-text-faint">
              Checking for existing message…
            </div>
          ) : futureSelfMessage ? (
            <div className="p-4 rounded-2xl bg-surface-border/15 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-text">
                  {futureSelfMessage.messageType === 'video' && <Video size={14} className="text-primary" />}
                  {futureSelfMessage.messageType === 'audio' && <Mic size={14} className="text-primary" />}
                  {futureSelfMessage.messageType === 'text' && <Type size={14} className="text-primary" />}
                  <span className="capitalize">{futureSelfMessage.messageType} Message Active</span>
                </div>
                <span className="text-[11px] text-text-faint">
                  {new Date(futureSelfMessage.createdAt).toLocaleDateString()}
                </span>
              </div>

              {futureSelfMessage.promptUsed && (
                <p className="text-[11px] text-primary italic">
                  Prompt: "{futureSelfMessage.promptUsed}"
                </p>
              )}

              {futureSelfMessage.messageType === 'video' && futureSelfMessage.mediaUrl && (
                <video
                  src={api.getVideoUrl(futureSelfMessage.mediaUrl)}
                  controls
                  playsInline
                  className="w-full aspect-video rounded-xl object-cover bg-black/60 shadow-inner"
                />
              )}

              {futureSelfMessage.messageType === 'audio' && futureSelfMessage.mediaUrl && (
                <audio src={api.getVideoUrl(futureSelfMessage.mediaUrl)} controls className="w-full" />
              )}

              {futureSelfMessage.messageType === 'text' && futureSelfMessage.text && (
                <div className="p-3 rounded-xl bg-surface text-xs text-text leading-relaxed whitespace-pre-wrap">
                  {futureSelfMessage.text}
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={handleDeleteFutureSelf}
                  disabled={deletingMessage}
                  className="text-xs text-red-400 hover:text-red-300 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <Trash2 size={12} /> {deletingMessage ? 'Deleting…' : 'Delete Message'}
                </button>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-2xl bg-surface-border/10 border border-dashed border-surface-border text-center flex flex-col items-center gap-2">
              <p className="text-xs text-text-muted">No future-self message created yet.</p>
              <button
                type="button"
                onClick={() => setShowRecorderModal(true)}
                className="text-xs text-primary font-semibold hover:underline"
              >
                Record or write one now &rarr;
              </button>
            </div>
          )}
        </section>

        {/* Recorder Modal */}
        {showRecorderModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <div
              className="w-full max-w-lg rounded-3xl p-6 md:p-8 shadow-2xl relative max-h-[90vh] overflow-y-auto"
              style={{ background: 'var(--color-surface, #18181f)', border: '1px solid var(--color-surface-border)' }}
            >
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-text">Create Message to Future Self</h3>
                <button
                  onClick={() => setShowRecorderModal(false)}
                  className="w-8 h-8 rounded-full flex items-center justify-center text-text-muted hover:text-text"
                >
                  <X size={16} />
                </button>
              </div>
              <FutureSelfRecorder
                existingMessage={futureSelfMessage}
                onComplete={() => {
                  setShowRecorderModal(false)
                  api.getFutureSelfMessage().then(msg => setFutureSelfMessage(msg))
                }}
                onSkip={() => setShowRecorderModal(false)}
              />
            </div>
          </div>
        )}
    </>
  )
}
