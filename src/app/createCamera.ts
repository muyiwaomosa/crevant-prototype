import { useSyncExternalStore } from 'react'
import { requestCamera, type CameraKind, type CameraProblem } from './liveCamera'

/**
 * SP-PRODUCT-007F (Porcelain Create): "Create, Capture, Publish". A tap on Create in the navigation asks for the camera
 * inside that tap (browsers, iPhone Safari above all, show their prompt most reliably then) and leaves the request here;
 * Create picks it up as it opens and starts on the full-screen camera. Nothing is ever recorded or kept: a request
 * Create doesn't take (the page didn't open, or opened as something else) is released after a short while.
 */
export type CreateCamera = { kind: CameraKind; request?: Promise<MediaStream>; unsupported: CameraProblem | null; at: number }

let pending: CreateCamera | null = null
let signal = 0
const listeners = new Set<() => void>()
const RELEASE_MS = 10_000

function release(p: CreateCamera | null) {
  void p?.request?.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => undefined)
}

/** Why the camera can't be asked for at all in this browser (an insecure page, or no camera support), or null. */
export function cameraUnsupported(): CameraProblem | null {
  if (typeof window !== 'undefined' && window.isSecureContext === false) return 'insecure'
  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
  return media?.getUserMedia ? null : 'no_camera'
}

/** Called inside the member's tap on Create: asks for the rear camera (no microphone for a photo). */
export function startCreateCamera(kind: CameraKind): void {
  release(pending)
  const unsupported = cameraUnsupported()
  const mine: CreateCamera = { kind, request: unsupported ? undefined : requestCamera(kind, 'environment'), unsupported, at: Date.now() }
  pending = mine
  pendingFile = null
  signal++
  listeners.forEach((f) => f())
  setTimeout(() => {
    if (pending !== mine) return
    pending = null
    release(mine)
  }, RELEASE_MS)
}

/** Create takes the request made in the tap (once); null when there is none, or it is stale. */
export function takeCreateCamera(): CreateCamera | null {
  const p = pending
  pending = null
  if (!p) return null
  if (Date.now() - p.at > RELEASE_MS) {
    release(p)
    return null
  }
  return p
}

/** Lets go of a request Create took but can't use (media already attached, a publish on its way). */
export function releaseCreateCamera(p: CreateCamera | null): void {
  release(p)
}

/** Changes with every tap on Create, so a Create that is already open can start the camera again. */
export function useCreateCameraSignal(): number {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f)
      return () => listeners.delete(f)
    },
    () => signal,
    () => signal,
  )
}

/**
 * SP-PRODUCT-007 Quick Picks (founder amendment, Dec 23): Library on the Create sheet opens the device's picker inside
 * the member's own tap, and the one photo or video chosen is handed to Create here, which opens straight on its
 * preview. Held only in memory, taken once, and dropped after a short while if Create doesn't take it.
 */
let pendingFile: { file: File; at: number } | null = null

/** Called once the member has chosen a file on the Create sheet. */
export function handCreateFile(file: File): void {
  release(pending)
  pending = null
  const mine = { file, at: Date.now() }
  pendingFile = mine
  signal++
  listeners.forEach((f) => f())
  setTimeout(() => {
    if (pendingFile === mine) pendingFile = null
  }, RELEASE_MS)
}

/** Create takes the chosen file (once); null when there is none, or it is stale. */
export function takeCreateFile(): File | null {
  const p = pendingFile
  pendingFile = null
  if (!p || Date.now() - p.at > RELEASE_MS) return null
  return p.file
}
