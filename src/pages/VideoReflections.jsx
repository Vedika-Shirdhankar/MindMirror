import { useState, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Video, Upload, Trash2, Play, Square, Circle, RotateCcw, Camera, Loader, X, Calendar, Film, RefreshCw, AlertCircle, Brain, MessageSquare, Activity, Check, Edit2, Zap, Heart, TrendingUp, Sparkles, BookOpen, AlertTriangle } from 'lucide-react'
import * as api from '../lib/api.js'
import { format } from 'date-fns'

// Older versions saved this text as a finished analysis when the AI failed.
const AI_UNAVAILABLE_PLACEHOLDER = '[AI analysis temporarily unavailable'

// One status for the page: 'processing' (waiting or analysing), 'failed', or 'completed'.
// A video that still holds the old placeholder text counts as failed, so it can be retried.
function videoStatus(r) {
  const status = r?.processingStatus
  if (status === 'pending' || status === 'processing') return 'processing'
  if (status === 'failed') return 'failed'
  if (typeof r?.transcript === 'string' && r.transcript.startsWith(AI_UNAVAILABLE_PLACEHOLDER)) return 'failed'
  return 'completed'
}

export default function VideoReflections() {
  const { t } = useTranslation()
  const [reflections, setReflections] = useState([])
  const [loading, setLoading] = useState(true)
  
  // Form states
  const [uploadMode, setUploadMode] = useState(null) // 'file' | 'record' | null
  const [title, setTitle] = useState('')
  const [note, setNote] = useState('')
  const [file, setFile] = useState(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  // Recording states
  const [recording, setRecording] = useState(false)
  const [recordedBlob, setRecordedBlob] = useState(null)
  const [mediaStream, setMediaStream] = useState(null)
  const [recordingTime, setRecordingTime] = useState(0)
  const mediaRecorderRef = useRef(null)
  const chunksRef = useRef([])
  const videoPreviewRef = useRef(null)
  
  // Playback modal state
  const [playingVideo, setPlayingVideo] = useState(null)
  const [editingTranscript, setEditingTranscript] = useState(false)
  const [transcriptDraft, setTranscriptDraft] = useState('')
  const [savingTranscript, setSavingTranscript] = useState(false)

  // Auto-polling: while any video is waiting for or going through AI analysis,
  // refresh the list every 5 seconds (and the open video, if its status changed).
  const anyBusy = reflections.some(r => videoStatus(r) === 'processing')
  useEffect(() => {
    if (!anyBusy) return undefined
    const interval = setInterval(async () => {
      try {
        const data = await api.getVideoReflections()
        setReflections(data)
        setPlayingVideo(current => {
          if (!current) return current
          const updated = data.find(r => r._id === current._id)
          return updated && videoStatus(updated) !== videoStatus(current) ? updated : current
        })
      } catch (err) {
        console.error('Polling failed', err)
      }
    }, 5000)
    return () => clearInterval(interval)
  }, [anyBusy])

  useEffect(() => {
    loadReflections()
  }, [])

  // Clean up camera stream on unmount
  useEffect(() => {
    return () => {
      stopCamera()
    }
  }, [mediaStream])

  // Attach live camera stream to video preview element whenever stream or mode changes
  useEffect(() => {
    if (uploadMode === 'record' && !recordedBlob && mediaStream && videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = mediaStream
    }
  }, [uploadMode, recordedBlob, mediaStream])

  // Timer effect for camera recording
  useEffect(() => {
    let interval
    if (recording) {
      setRecordingTime(0)
      interval = setInterval(() => {
        setRecordingTime(prev => prev + 1)
      }, 1000)
    } else {
      setRecordingTime(0)
    }
    return () => clearInterval(interval)
  }, [recording])

  async function loadReflections() {
    setLoading(true)
    setError('')
    try {
      const data = await api.getVideoReflections()
      setReflections(data)
    } catch (err) {
      setError(err.message || 'Failed to load video reflections.')
    } finally {
      setLoading(false)
    }
  }

  // Camera initialization
  async function startCamera() {
    setError('')
    setRecordedBlob(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: true
      })
      setMediaStream(stream)
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream
      }
    } catch (err) {
      setError('Unable to access camera or microphone. Please ensure permissions are granted.')
    }
  }

  function stopCamera() {
    if (mediaStream) {
      mediaStream.getTracks().forEach(track => track.stop())
      setMediaStream(null)
    }
  }

  function getSupportedMimeType() {
    const candidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
    ]
    for (const type of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type)) {
        return type
      }
    }
    return ''
  }

  function handleStartRecording() {
    if (!mediaStream) return
    chunksRef.current = []
    setError('')
    setRecordedBlob(null)
    
    const chosenMime = getSupportedMimeType()
    const options = chosenMime ? { mimeType: chosenMime } : undefined

    try {
      const recorder = new MediaRecorder(mediaStream, options)
      mediaRecorderRef.current = recorder

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunksRef.current.push(e.data)
        }
      }

      recorder.onstop = () => {
        const actualType = recorder.mimeType || chosenMime || 'video/webm'
        const blob = new Blob(chunksRef.current, { type: actualType })
        if (blob.size > 0) {
          setRecordedBlob(blob)
        } else {
          setError('Recorded video was empty. Please record again.')
        }
      }

      recorder.start(100) // Collect chunks every 100ms
      setRecording(true)
    } catch (err) {
      setError('Recording failed: ' + err.message)
    }
  }

  function handleStopRecording() {
    if (mediaRecorderRef.current && recording) {
      try {
        mediaRecorderRef.current.stop()
      } catch (e) {
        console.warn('Error stopping recorder', e)
      }
      setRecording(false)
    }
  }

  function handleCancelForm() {
    stopCamera()
    setUploadMode(null)
    setTitle('')
    setNote('')
    setFile(null)
    setRecordedBlob(null)
    setError('')
  }

  async function handleSaveReflection(e) {
    e.preventDefault()
    if (recording) {
      setError('Please click Stop Record before saving.')
      return
    }

    if (!title.trim()) {
      setError('Please add a title for your reflection.')
      return
    }

    if (uploadMode === 'file') {
      if (!file || file.size === 0) {
        setError('Please select a valid video file.')
        return
      }
    }

    if (uploadMode === 'record') {
      if (!recordedBlob || recordedBlob.size === 0) {
        setError('Please record a video reflection before saving.')
        return
      }
    }

    setSubmitting(true)
    setError('')

    const formData = new FormData()
    formData.append('title', title.trim())
    if (note && note.trim()) {
      formData.append('note', note.trim())
    }

    if (uploadMode === 'file') {
      formData.append('video', file, file.name)
    } else {
      const actualType = (recordedBlob.type || '').toLowerCase()
      const ext = actualType.includes('mp4') ? '.mp4' : actualType.includes('mov') ? '.mov' : '.webm'
      formData.append('video', recordedBlob, `recorded-reflection-${Date.now()}${ext}`)
    }

    try {
      const newRef = await api.uploadVideoReflection(formData)
      if (newRef) {
        setReflections(prev => [newRef, ...prev.filter(r => r._id !== newRef._id)])
      } else {
        await loadReflections()
      }
      handleCancelForm()
    } catch (err) {
      setError(err.message || 'Failed to save reflection.')
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(id) {
    if (!confirm('Are you sure you want to delete this reflection?')) return
    try {
      await api.deleteVideoReflection(id)
      setReflections(prev => prev.filter(r => r._id !== id))
      if (playingVideo?._id === id) setPlayingVideo(null)
    } catch (err) {
      setError(err.message || 'Failed to delete reflection.')
    }
  }

  async function handleRetry(id) {
    try {
      // Optimistically set to processing
      setReflections(prev => prev.map(r => r._id === id ? { ...r, processingStatus: 'processing' } : r))
      await api.retryVideoAnalysis(id)
    } catch (err) {
      setError(err.message || 'Failed to retry analysis.')
      // Revert optimism if failed
      loadReflections()
    }
  }

  async function handleSaveTranscript() {
    if (!playingVideo) return;
    setSavingTranscript(true);
    try {
      await api.updateVideoTranscript(playingVideo._id, transcriptDraft);
      const updated = { ...playingVideo, transcript: transcriptDraft };
      setPlayingVideo(updated);
      setReflections(prev => prev.map(r => r._id === updated._id ? updated : r));
      setEditingTranscript(false);
    } catch (err) {
      setError(err.message || 'Failed to save transcript.');
    } finally {
      setSavingTranscript(false);
    }
  }

  function formatTime(secs) {
    const m = Math.floor(secs / 60).toString().padStart(2, '0')
    const s = (secs % 60).toString().padStart(2, '0')
    return `${m}:${s}`
  }

  return (
    <div className="max-w-4xl mx-auto px-6 py-8">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl font-bold text-text">{t('videos.title')}</h1>
          <p className="text-xs mt-1 text-text/50">
            Record messages during calm moments. MindMirror surfaces them when life feels overwhelming. ({reflections.length} saved)
          </p>
        </div>

        {!uploadMode && (
          <div className="flex gap-2">
            <button
              onClick={() => { setUploadMode('record'); startCamera(); }}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold border transition-all"
              style={{ borderColor: 'rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.02)', color: 'var(--color-text)' }}
            >
              <Camera size={14} className="text-[#AFA9EC]" />
              Record Video
            </button>
            <button
              onClick={() => setUploadMode('file')}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-opacity hover:opacity-90"
              style={{ background: '#7F77DD', color: 'white' }}
            >
              <Upload size={14} />
              Upload Reflection
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="mb-6 p-4 rounded-xl text-sm" style={{ background: 'rgba(226,75,74,0.1)', border: '1px solid rgba(226,75,74,0.3)', color: '#f09595' }}>
          {error}
        </div>
      )}

      {/* Creation forms */}
      {uploadMode && (
        <div className="rounded-2xl p-6 mb-8 fade-up" style={{ background: 'var(--color-surface)', border: '1px solid var(--color-surface-border)' }}>
          <div className="flex items-center justify-between mb-5 border-b pb-3" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
            <h2 className="text-base font-semibold" style={{ color: 'var(--color-text)' }}>
              {uploadMode === 'file' ? 'Upload Video Reflection' : 'Record Video Reflection'}
            </h2>
            <button onClick={handleCancelForm} className="text-white/40 hover:text-white p-1 rounded-lg">
              <X size={16} />
            </button>
          </div>

          <form onSubmit={handleSaveReflection} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
              
              {/* Media input column */}
              <div className="md:col-span-6 flex flex-col justify-center">
                {uploadMode === 'file' ? (
                  <div className="border-2 border-dashed rounded-2xl p-6 flex flex-col items-center justify-center text-center cursor-pointer transition-colors hover:border-[#7F77DD]/50 min-h-[260px] bg-black/10"
                    style={{ borderColor: file ? '#7F77DD' : 'rgba(255,255,255,0.1)' }}
                  >
                    <input
                      type="file"
                      id="video-upload"
                      accept="video/*"
                      onChange={e => {
                        setFile(e.target.files[0])
                        setError('')
                      }}
                      className="hidden"
                    />
                    <label htmlFor="video-upload" className="cursor-pointer flex flex-col items-center justify-center space-y-3 w-full h-full">
                      <div className="w-12 h-12 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-[#AFA9EC]">
                        <Film size={20} />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-white">
                          {file ? file.name : 'Select video file'}
                        </p>
                        <p className="text-xs text-white/40 mt-1">
                          {file ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : 'MP4, MOV, WebM, or MKV'}
                        </p>
                      </div>
                    </label>
                  </div>
                ) : (
                  <div className="rounded-2xl overflow-hidden relative border bg-black/40 min-h-[260px] flex flex-col justify-between" style={{ borderColor: 'rgba(255,255,255,0.08)' }}>
                    
                    {/* Video preview or playback element */}
                    {!recordedBlob ? (
                      <video
                        ref={videoPreviewRef}
                        autoPlay
                        muted
                        playsInline
                        className="w-full h-full object-cover aspect-video"
                      />
                    ) : (
                      <video
                        src={URL.createObjectURL(recordedBlob)}
                        controls
                        className="w-full h-full object-cover aspect-video"
                      />
                    )}

                    {/* Camera Control overlay */}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent flex flex-col justify-between p-4 pointer-events-none">
                      <div className="flex justify-between items-center w-full">
                        {recording && (
                          <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-red-600/90 text-[10px] font-bold text-white uppercase animate-pulse">
                            <span className="w-1.5 h-1.5 rounded-full bg-white" />
                            <span>Rec {formatTime(recordingTime)}</span>
                          </div>
                        )}
                        {recordedBlob && (
                          <div className="px-2.5 py-1 rounded-full bg-emerald-600/90 text-[10px] font-bold text-white uppercase">
                            Recorded
                          </div>
                        )}
                      </div>

                      <div className="flex justify-center gap-3 w-full pointer-events-auto mt-auto pt-4">
                        {!recordedBlob ? (
                          !recording ? (
                            <button
                              type="button"
                              onClick={handleStartRecording}
                              className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors"
                            >
                              <Circle size={12} fill="white" />
                              Start Record
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleStopRecording}
                              className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-white hover:bg-gray-100 text-black transition-colors"
                            >
                              <Square size={12} fill="black" />
                              Stop Record
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setRecordedBlob(null); startCamera(); }}
                            className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border transition-all"
                            style={{ borderColor: 'rgba(255,255,255,0.15)', background: 'var(--color-surface)', color: 'var(--color-text)' }}
                          >
                            <RotateCcw size={12} />
                            Retake Video
                          </button>
                        )}
                      </div>
                    </div>

                  </div>
                )}
              </div>

              {/* Text input column */}
              <div className="md:col-span-6 space-y-4">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-white/50 block mb-1.5">{t('videos.titleLabel')}</label>
                  <input
                    type="text"
                    value={title}
                    onChange={e => { setTitle(e.target.value); setError(''); }}
                    placeholder={t('videos.titlePlaceholder')}
                    required
                    className="w-full px-4 py-2.5 rounded-xl text-sm outline-none border"
                    style={{ background: 'rgba(0,0,0,0.2)', borderColor: 'rgba(255,255,255,0.08)', color: 'var(--color-text)' }}
                  />
                </div>
                
                <div>
                  <label className="text-xs font-semibold uppercase tracking-wider text-white/50 block mb-1.5">{t('videos.noteLabel')}</label>
                  <textarea
                    value={note}
                    onChange={e => setNote(e.target.value)}
                    placeholder="Reflect on why you logged this, what triggered it, or how you feel as you record this..."
                    rows={6}
                    className="w-full px-4 py-2.5 rounded-xl text-sm outline-none resize-none leading-relaxed border"
                    style={{ background: 'rgba(0,0,0,0.2)', borderColor: 'rgba(255,255,255,0.08)', color: 'var(--color-text)' }}
                  />
                </div>
              </div>

            </div>

            {/* Actions */}
            <div className="flex gap-2 justify-end border-t pt-4" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
              <button
                type="button"
                onClick={handleCancelForm}
                disabled={submitting}
                className="px-4 py-2 rounded-xl text-sm border transition-opacity hover:opacity-70 disabled:opacity-40"
                style={{ borderColor: 'rgba(255,255,255,0.12)', color: 'var(--color-text-muted)' }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex items-center gap-2 px-5 py-2 rounded-xl text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-40"
                style={{ background: '#7F77DD', color: 'white' }}
              >
                {submitting ? (
                  <><Loader size={13} className="animate-spin" /> Saving Reflection...</>
                ) : (
                  'Save Reflection'
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Gallery List */}
      {loading ? (
        <div className="flex justify-center py-12">
          <Loader className="animate-spin text-[#7F77DD]" size={24} />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {reflections.map(r => (
            <div key={r._id} className="rounded-2xl overflow-hidden border border-white/5 bg-white/[0.02] hover:border-white/10 transition-all flex flex-col group shadow-lg">
              
              {/* Media Thumbnail */}
              <div className="relative aspect-video rounded-t-2xl overflow-hidden bg-black/40 border-b border-white/5 cursor-pointer"
                onClick={() => {
                  setPlayingVideo(r);
                }}
              >
                <video src={api.getVideoUrl(r.videoUrl)} className="w-full h-full object-cover" preload="metadata" />
                
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  {videoStatus(r) === 'processing' ? (
                     <div className="flex flex-col items-center gap-2">
                       <Loader size={24} className="animate-spin text-[#7F77DD]" />
                       <span className="text-xs font-semibold text-white">Analyzing...</span>
                     </div>
                  ) : videoStatus(r) === 'failed' ? (
                     <div className="w-12 h-12 rounded-full bg-red-500/80 flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
                       <AlertCircle size={18} fill="white" color="white" />
                     </div>
                  ) : (
                     <div className="w-12 h-12 rounded-full bg-[#7F77DD] flex items-center justify-center shadow-lg transform scale-90 group-hover:scale-100 transition-transform">
                       <Play size={18} fill="white" color="white" className="ml-0.5" />
                     </div>
                  )}
                </div>
                
                <div className="absolute bottom-3 right-3 flex gap-2">
                  {videoStatus(r) === 'failed' && (
                    <div className="bg-red-500/80 backdrop-blur-sm text-[10px] px-2.5 py-1 rounded-md text-white flex items-center gap-1 font-semibold uppercase tracking-wider">
                      <AlertCircle size={10} /> AI Failed
                    </div>
                  )}
                  {videoStatus(r) === 'processing' && (
                    <div className="bg-orange-500/80 backdrop-blur-sm text-[10px] px-2.5 py-1 rounded-md text-white flex items-center gap-1 font-semibold uppercase tracking-wider">
                      <RefreshCw size={10} className="animate-spin" /> Processing
                    </div>
                  )}
                  {videoStatus(r) === 'completed' && (
                    <div className="bg-black/60 backdrop-blur-sm text-[10px] px-2.5 py-1 rounded-md text-white/70 flex items-center gap-1 font-semibold uppercase tracking-wider">
                      <Film size={10} /> Video
                    </div>
                  )}
                </div>
              </div>

              {/* Card Meta Content */}
              <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-xs text-white/40">
                    <Calendar size={11} />
                    <span>{format(new Date(r.createdAt), 'MMMM d, yyyy')}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-white line-clamp-1 group-hover:text-[#AFA9EC] transition-colors">{r.title}</h3>
                  {r.note && (
                    <p className="text-xs text-white/50 leading-relaxed line-clamp-2">{r.note}</p>
                  )}
                </div>

                <div className="flex justify-between items-center pt-3 border-t border-white/5 mt-auto">
                  {videoStatus(r) === 'failed' ? (
                    <button
                      onClick={() => handleRetry(r._id)}
                      className="text-xs font-semibold flex items-center gap-1.5 text-white bg-white/10 hover:bg-white/20 transition-colors px-3 py-1.5 rounded-lg"
                    >
                      <RefreshCw size={12} /> Retry AI Analysis
                    </button>
                  ) : (
                    <div />
                  )}
                  <button
                    onClick={() => handleDelete(r._id)}
                    className="text-white/30 hover:text-red-500 transition-colors p-1.5 rounded-lg hover:bg-white/5 ml-auto"
                    title="Delete reflection"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

            </div>
          ))}
          
          {reflections.length === 0 && (
            <div className="col-span-full text-center py-16 px-6 border border-white/10 rounded-3xl bg-surface/50 my-4 fade-up">
              <div className="text-4xl mb-3">🎥</div>
              <h3 className="text-base font-bold text-text mb-1">{t('videos.noVideos')}</h3>
              <p className="text-xs text-text/50 max-w-md mx-auto mb-5 leading-relaxed">
                Record a short video reflection when you feel clear-headed or hopeful. MindMirror will gently surface it back to you when life gets challenging.
              </p>
              <button
                onClick={() => { setUploadMode('record'); startCamera(); }}
                className="px-5 py-2.5 rounded-2xl bg-primary text-white font-bold text-xs shadow-lg shadow-primary/25 hover:scale-105 transition-all inline-flex items-center gap-2"
              >
                <Camera size={15} /> Record your first reflection
              </button>
            </div>
          )}
        </div>
      )}

      {/* Playback Modal */}
      {playingVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => { setPlayingVideo(null); setEditingTranscript(false); }}
        >
          <div className="relative w-full max-w-2xl bg-[#13121a] border border-white/10 rounded-3xl p-6 shadow-2xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto fade-up custom-scrollbar"
            onClick={e => e.stopPropagation()}
          >
            <button onClick={() => { setPlayingVideo(null); setEditingTranscript(false); }} className="absolute top-4 right-4 text-white/50 hover:text-white transition-colors p-1.5 rounded-full hover:bg-white/10 z-10">
              <X size={18} />
            </button>
            <h3 className="text-sm font-semibold pr-8 text-white">{playingVideo.title}</h3>
            
            <div className="aspect-video w-full rounded-2xl overflow-hidden bg-black border border-white/5 relative shrink-0">
              <video src={api.getVideoUrl(playingVideo.videoUrl)} controls autoPlay className="w-full h-full" />
            </div>

            {playingVideo.note && (
              <div className="bg-white/[0.02] border border-white/5 rounded-xl p-4 mt-2 shrink-0">
                <p className="text-[10px] uppercase font-bold tracking-wider text-white/40 mb-1">Reflection Note</p>
                <p className="text-xs leading-relaxed text-white/70 whitespace-pre-wrap">{playingVideo.note}</p>
              </div>
            )}

            {/* Premium Processing State */}
            {videoStatus(playingVideo) === 'processing' && (
              <div className="flex flex-col items-center justify-center py-12 px-4 text-center mt-2 border border-white/5 bg-white/[0.02] rounded-2xl">
                <div className="relative mb-6">
                  <div className="absolute inset-0 bg-[#7F77DD]/20 rounded-full blur-xl animate-pulse" />
                  <div className="w-16 h-16 rounded-full bg-[#7F77DD]/10 border border-[#7F77DD]/30 flex items-center justify-center relative animate-pulse">
                    <Sparkles size={24} className="text-[#AFA9EC]" />
                  </div>
                </div>
                <h3 className="text-sm font-bold text-white mb-2">Analyzing your reflection...</h3>
                <p className="text-xs text-white/50 max-w-sm mb-4 leading-relaxed">
                  MindMirror is carefully listening, understanding emotions, and discovering patterns to create personalized insights.
                </p>
                <div className="flex gap-1.5 mt-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#7F77DD] animate-bounce" style={{ animationDelay: '0ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#7F77DD] animate-bounce" style={{ animationDelay: '150ms' }} />
                  <span className="w-1.5 h-1.5 rounded-full bg-[#7F77DD] animate-bounce" style={{ animationDelay: '300ms' }} />
                </div>
              </div>
            )}

            {/* AI Insights and Transcript */}
            {videoStatus(playingVideo) === 'completed' && (
              <div className="space-y-4 mt-2">
                <p className="text-[10px] uppercase font-bold tracking-wider text-white/40 flex items-center gap-1.5">
                  <Sparkles size={11} className="text-[#AFA9EC]" />
                  {t('home.aiWritten')} · may contain mistakes
                </p>

                {/* AI Summary and Insight */}
                <div className="bg-[#7F77DD]/10 border border-[#7F77DD]/20 rounded-xl p-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#7F77DD]/20 flex items-center justify-center shrink-0">
                      <Brain size={16} className="text-[#AFA9EC]" />
                    </div>
                    <div>
                      <p className="text-sm text-[#e8e6f0] font-medium leading-relaxed">{playingVideo.summary}</p>
                      {playingVideo.aiGeneratedInsights && (
                        <p className="text-xs text-[#AFA9EC] mt-2 italic">"{playingVideo.aiGeneratedInsights}"</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Metadata Tags */}
                <div className="flex flex-wrap gap-2">
                  {playingVideo.dominant_emotion && (
                    <span className="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border border-[#7F77DD]/20 bg-[#7F77DD]/10 text-[#AFA9EC]">
                      {playingVideo.dominant_emotion}
                    </span>
                  )}
                  {playingVideo.themes?.map(theme => (
                    <span key={theme} className="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border border-white/10 bg-white/5 text-white/70">
                      {theme.replace(/_/g, ' ')}
                    </span>
                  ))}
                  {playingVideo.mood_score && (
                    <span className="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border border-white/10 bg-white/5 text-white/70">
                      Distress: {playingVideo.mood_score}/10
                    </span>
                  )}
                  {playingVideo.stress_level && (
                    <span className="px-2.5 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider border border-white/10 bg-white/5 text-white/70">
                      Stress: {playingVideo.stress_level}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Emotional Patterns */}
                  {playingVideo.emotional_patterns?.length > 0 && (
                    <div className="bg-white/[0.02] border border-white/5 rounded-xl p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <Activity size={14} className="text-[#AFA9EC]" />
                        <p className="text-[10px] uppercase font-bold tracking-wider text-white/60">Emotional Patterns</p>
                      </div>
                      <ul className="space-y-1.5">
                        {playingVideo.emotional_patterns.map((p, i) => (
                          <li key={i} className="text-xs text-white/70 flex items-start gap-1.5"><span className="text-[#7F77DD] mt-0.5">•</span> <span>{p}</span></li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Cognitive Distortions */}
                  {playingVideo.cognitive_distortions?.length > 0 && (
                    <div className="bg-white/[0.02] border border-white/5 rounded-xl p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <AlertTriangle size={14} className="text-[#AFA9EC]" />
                        <p className="text-[10px] uppercase font-bold tracking-wider text-white/60">Cognitive Distortions</p>
                      </div>
                      <ul className="space-y-1.5">
                        {playingVideo.cognitive_distortions.map((d, i) => (
                          <li key={i} className="text-xs text-white/70 flex items-start gap-1.5"><span className="text-orange-400 mt-0.5">•</span> <span>{d}</span></li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {/* Coping Suggestions */}
                  {playingVideo.coping_suggestions?.length > 0 && (
                    <div className="bg-white/[0.02] border border-white/5 rounded-xl p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <Heart size={14} className="text-[#64d8b4]" />
                        <p className="text-[10px] uppercase font-bold tracking-wider text-white/60">Coping Strategies</p>
                      </div>
                      <ul className="space-y-1.5">
                        {playingVideo.coping_suggestions.map((c, i) => (
                          <li key={i} className="text-xs text-white/70 flex items-start gap-1.5"><span className="text-[#64d8b4] mt-0.5">•</span> <span>{c}</span></li>
                        ))}
                      </ul>
                    </div>
                  )}
                  
                  {/* Actionable Next Steps */}
                  {playingVideo.actionable_next_steps?.length > 0 && (
                    <div className="bg-white/[0.02] border border-white/5 rounded-xl p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <TrendingUp size={14} className="text-[#AFA9EC]" />
                        <p className="text-[10px] uppercase font-bold tracking-wider text-white/60">Next Steps</p>
                      </div>
                      <ul className="space-y-1.5">
                        {playingVideo.actionable_next_steps.map((a, i) => (
                          <li key={i} className="text-xs text-white/70 flex items-start gap-1.5"><span className="text-[#7F77DD] mt-0.5">•</span> <span>{a}</span></li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* Editable Transcript */}
                <div className="bg-black/30 border border-white/5 rounded-xl p-4 flex flex-col">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <MessageSquare size={14} className="text-white/40" />
                      <p className="text-[10px] uppercase font-bold tracking-wider text-white/40">{t('videos.transcript')}</p>
                    </div>
                    {!editingTranscript ? (
                      <button onClick={() => { setTranscriptDraft(playingVideo.transcript || ''); setEditingTranscript(true); }} className="text-[10px] flex items-center gap-1 font-semibold uppercase tracking-wider text-[#AFA9EC] hover:text-white transition-colors">
                        <Edit2 size={10} /> Edit
                      </button>
                    ) : (
                      <div className="flex gap-2">
                        <button onClick={() => setEditingTranscript(false)} className="text-[10px] font-semibold uppercase tracking-wider text-white/40 hover:text-white transition-colors">
                          Cancel
                        </button>
                        <button onClick={handleSaveTranscript} disabled={savingTranscript} className="text-[10px] flex items-center gap-1 font-semibold uppercase tracking-wider text-[#64d8b4] hover:brightness-110 transition-colors disabled:opacity-50">
                          {savingTranscript ? <Loader size={10} className="animate-spin" /> : <Check size={10} />} Save
                        </button>
                      </div>
                    )}
                  </div>
                  
                  {editingTranscript ? (
                    <textarea
                      value={transcriptDraft}
                      onChange={(e) => setTranscriptDraft(e.target.value)}
                      className="w-full bg-black/40 border border-white/10 rounded-lg p-3 text-xs leading-relaxed text-white/80 outline-none focus:border-[#7F77DD]/50 min-h-[160px] resize-y"
                    />
                  ) : (
                    <div className="max-h-48 overflow-y-auto pr-2 custom-scrollbar">
                      <p className="text-xs leading-relaxed text-white/60 whitespace-pre-wrap">{playingVideo.transcript || 'No transcript generated.'}</p>
                    </div>
                  )}
                </div>
                
              </div>
            )}
            
            {videoStatus(playingVideo) === 'failed' && (
              <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex flex-col items-center justify-center py-6 text-center mt-2">
                <AlertCircle size={24} className="text-red-400 mb-2" />
                <p className="text-sm font-semibold text-red-200">AI Analysis Failed</p>
                <p className="text-xs text-red-400 mt-1 max-w-sm mb-4">We couldn't process the transcript and insights for this video. The video itself is safe.</p>
                <button
                  onClick={() => {
                    handleRetry(playingVideo._id);
                    setPlayingVideo(null);
                  }}
                  className="text-xs font-semibold flex items-center gap-1.5 text-white bg-red-500/20 hover:bg-red-500/30 transition-colors px-4 py-2 rounded-lg"
                >
                  <RefreshCw size={12} /> Retry Now
                </button>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  )
}
