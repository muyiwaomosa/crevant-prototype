// TEST ONLY. Never deployed: it lives outside src and is built only by scripts/e2e/video-attention-evidence.sh
// (vite --config e2e/harness/video-attention.vite.config.ts).
//
// PTS-2 video attention evidence. Mounts the REAL member app video tracker (useVideoCompletion, src/app/videoSession.ts)
// on a real <video controls> element playing a 12-second fixture. The two video calls are NOT mocked: they go to
// window.__videoDb, which e2e/video-attention-evidence.cjs provides (Playwright exposeFunction) and which calls
// public.app_video_session_start / public.app_video_session_report as a synthetic member in the LOCAL throwaway
// database seeded by scripts/db/video-attention-evidence.sh. The bridge can delay the start's answer, as a slow
// connection does. Synthetic test members only; nothing is sent to any hosted service.
import { StrictMode, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { useVideoCompletion } from '../../../src/app/videoSession'
import type { AppApi, Post } from '../../../src/app/api'

type Bridge = (call: 'start' | 'report', arg: unknown) => Promise<unknown>
const db = (window as unknown as { __videoDb: Bridge }).__videoDb
const POST = (window as unknown as { __videoPost: string }).__videoPost

const api = {
  videoSessionStart: async () => {
    const r = (await db('start', POST)) as Record<string, unknown>
    return r && r.eligible === true ? { eligible: true, session: r.session, durationMs: r.duration_ms, requiredMs: r.required_ms, minSeconds: r.min_seconds } : { eligible: false, reason: String(r?.reason ?? 'unavailable') }
  },
  videoSessionReport: async (session: string, intervals: unknown, final: boolean) => {
    const r = (await db('report', { session, intervals, final })) as Record<string, unknown>
    return { status: r.status, coveragePct: Number(r.coverage_pct ?? 0), points: Number(r.points ?? 0), clique: r.clique === true }
  },
} as unknown as AppApi

const post = { id: POST, isMine: false } as unknown as Post

function Player() {
  const ref = useRef<HTMLVideoElement>(null)
  const h = useVideoCompletion(api, post, ref, () => undefined, true, true)
  return (
    <video
      ref={ref}
      src="/vp8-12s-test-pattern.webm"
      controls
      muted
      playsInline
      preload="auto"
      width={320}
      data-testid="player"
      onPlay={h.onPlay}
      onTimeUpdate={h.onTimeUpdate}
      onPause={h.onPause}
      onSeeking={h.onSeeking}
      onEnded={h.onEnded}
    />
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Player />
  </StrictMode>,
)
