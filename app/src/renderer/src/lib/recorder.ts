import { useCallback, useEffect, useRef, useState } from 'react'

export interface Recording {
  file: File
  durationMs: number
  waveform: number[]
}

const BARS = 48
const SAMPLE_MS = 80

/** Squeezes any number of loudness samples into the bars a voice message shows. */
export function toWaveform(levels: number[], bars = BARS): number[] {
  if (levels.length === 0) return []
  const peak = Math.max(...levels, 0.05)
  return Array.from({ length: Math.min(bars, levels.length) }, (_, i) => {
    const count = Math.min(bars, levels.length)
    const part = levels.slice(
      Math.floor((i * levels.length) / count),
      Math.max(Math.floor(((i + 1) * levels.length) / count), 1),
    )
    return Math.round((Math.max(...part, 0) / peak) * 1024)
  })
}

interface Session {
  recorder: MediaRecorder
  stream: MediaStream
  audio: AudioContext
  chunks: Blob[]
  levels: number[]
  timer: ReturnType<typeof setInterval>
  startedAt: number
  ended?: Promise<void>
}

/**
 * Asks for the microphone and records. Null when it is no longer wanted once somebody allowed it:
 * the chat can be another one by then.
 */
export async function record(
  wanted: () => boolean,
  onLevel: (elapsed: number, levels: number[]) => void,
): Promise<Session | null> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  })
  const letGo = (): void => stream.getTracks().forEach((t) => t.stop())
  if (!wanted()) {
    letGo()
    return null
  }
  let audio: AudioContext | undefined
  try {
    audio = new AudioContext()
    const analyser = audio.createAnalyser()
    analyser.fftSize = 1024
    audio.createMediaStreamSource(stream).connect(analyser)
    const samples = new Float32Array(analyser.fftSize)
    const recorder = new MediaRecorder(stream, {
      mimeType: 'audio/webm;codecs=opus',
      audioBitsPerSecond: 32_000,
    })
    const chunks: Blob[] = []
    const levels: number[] = []
    recorder.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data)
    recorder.start()
    const startedAt = Date.now()
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples)
      let sum = 0
      for (const v of samples) sum += v * v
      levels.push(Math.min(1, Math.sqrt(sum / samples.length) * 4))
      onLevel(Date.now() - startedAt, levels.slice(-BARS))
    }, SAMPLE_MS)
    return { recorder, stream, audio, chunks, levels, timer, startedAt }
  } catch (error) {
    // Such as a browser that cannot make this kind of file: the microphone must not stay on.
    letGo()
    void audio?.close()
    throw error
  }
}

/** Stops a recorder. One that stopped by itself, as when the microphone is gone, says no more. */
export function endOf(recorder: MediaRecorder): Promise<void> {
  return new Promise((resolve) => {
    if (recorder.state === 'inactive') return resolve()
    recorder.onstop = () => resolve()
    recorder.stop()
  })
}

export interface Recorder {
  active: boolean
  elapsed: number
  levels: number[]
  start: () => Promise<void>
  /** Ends the recording; null when nothing useful was recorded. */
  stop: () => Promise<Recording | null>
  cancel: () => void
}

export function useRecorder(): Recorder {
  const session = useRef<Session | null>(null)
  /** The question for the microphone that is open. */
  const asking = useRef<object | null>(null)
  const [state, setState] = useState<{ elapsed: number; levels: number[] } | null>(null)

  const release = useCallback(() => {
    const s = session.current
    session.current = null
    setState(null)
    if (!s) return
    clearInterval(s.timer)
    s.stream.getTracks().forEach((t) => t.stop())
    void s.audio.close()
  }, [])

  const cancel = useCallback(() => {
    asking.current = null
    const s = session.current
    if (s && s.recorder.state !== 'inactive') {
      s.recorder.onstop = null
      s.recorder.stop()
    }
    release()
  }, [release])

  useEffect(() => cancel, [cancel])

  const start = useCallback(async () => {
    if (session.current || asking.current) return
    const own = (asking.current = {})
    try {
      const wanted = (): boolean => asking.current === own
      const s = await record(wanted, (elapsed, levels) => setState({ elapsed, levels }))
      if (!s) return
      session.current = s
      setState({ elapsed: 0, levels: [] })
    } finally {
      if (asking.current === own) asking.current = null
    }
  }, [])

  const stop = useCallback(async () => {
    const s = session.current
    if (!s) return null
    const durationMs = Date.now() - s.startedAt
    await (s.ended ??= endOf(s.recorder))
    release()
    if (durationMs < 500 || s.chunks.length === 0) return null
    const file = new File(s.chunks, 'voice-message.webm', { type: 'audio/webm' })
    return { file, durationMs, waveform: toWaveform(s.levels) }
  }, [release])

  return {
    active: state !== null,
    elapsed: state?.elapsed ?? 0,
    levels: state?.levels ?? [],
    start,
    stop,
    cancel,
  }
}
