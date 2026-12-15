// src/futureyou/ParkSheet.jsx — write a thought down and choose when it comes back
import { useState } from 'react'
import { Lock } from 'lucide-react'
import { futureYouApi } from '../lib/api.js'
import { Button, Modal } from '../dayframe/components/ui.jsx'
import { ErrorBox, SupportPanel, muted, useReturnPicker } from './shared.jsx'

export default function ParkSheet({ open, onClose, onParked, origin = 'manual', defaultSession = false }) {
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [support, setSupport] = useState(null)
  const [note, setNote] = useState('')
  const picker = useReturnPicker(defaultSession ? { returnMode: 'after_session' } : undefined)

  // The text lives only in memory: if saving fails it stays on screen, but it is never
  // written to the browser's storage.
  const submit = async (acknowledgedSupport = false) => {
    setSaving(true); setError('')
    try {
      const r = await futureYouApi.park({ text, origin, acknowledgedSupport, ...picker.fields() })
      if (r.needsSupport) { setSupport(r.support); return }
      setText(''); setSupport(null)
      setNote(r.shiftedForQuietHours ? 'That time is in your quiet hours, so it will come back in the morning instead.' : '')
      onParked?.(r.thought, r.shiftedForQuietHours)
    } catch (e) {
      setError(`Couldn't park that right now. Your words are still here. (${e.message})`)
    } finally {
      setSaving(false)
    }
  }

  const close = () => { setSupport(null); setError(''); onClose() }

  return (
    <Modal open={open} onClose={close} title={support ? 'Before you park this' : 'Park a thought'}>
      {support ? (
        <SupportPanel support={support} onClose={close} onContinue={() => submit(true)} />
      ) : (
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-2 text-sm" style={muted}>
            What's on your mind?
            <textarea
              className="fy-area"
              rows={4}
              maxLength={1000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Write it down so you don't have to hold it."
              autoFocus
            />
          </label>
          <div className="flex flex-col gap-2">
            <div className="text-sm" style={muted}>When should it come back?</div>
            {picker.ui}
          </div>
          <p className="flex items-start gap-2 text-xs" style={muted}>
            <Lock size={14} className="shrink-0 mt-0.5" /> Encrypted and private. It comes back only when you choose — the notification never shows what you wrote.
          </p>
          {error && <ErrorBox message={error} onRetry={() => submit(false)} />}
          {note && <p className="text-xs" style={muted}>{note}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={close}>Cancel</Button>
            <Button onClick={() => submit(false)} disabled={saving || !text.trim() || !picker.valid}>
              {saving ? 'Parking…' : 'Park it'}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
