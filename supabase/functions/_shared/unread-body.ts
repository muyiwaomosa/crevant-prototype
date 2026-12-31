// Reads and discards what is left of a small request body before the function
// answers. post-media calls it right before every response goes out.
//
// Why: when a function answers while the caller's body is still unread, the
// Edge Runtime cuts that body short ("error in user worker connection: user
// body write aborted" in its log). If the body was still arriving, in more
// than one piece, it can also close the connection the request came in on
// without a word, so the next request a gateway sends on that connection gets
// no answer, which a hosted caller would see as a 504 after 150 seconds.
// Reproduced on runtime 1.78.1 by scripts/e2e/functions-policy-edge.sh (2a).
// See also https://github.com/supabase/edge-runtime/issues/790 and
// https://github.com/supabase/supabase/issues/53601.
//
// It decides nothing. Authentication and every other check have already
// finished; the bytes are never kept, parsed or logged. It is bounded, because
// the caller may not be signed in: a body declared larger than the limit is
// not touched at all, one that turns out larger is given up at the limit, and
// a caller who stops sending is given up after the time limit.
export const UNREAD_BODY_MAX_BYTES = 16_384
export const UNREAD_BODY_MAX_MS = 1_000

/** none: nothing was unread. read: read to its end and discarded. left: over a limit (or it broke), so abandoned. Never throws. */
export async function settleUnreadBody(req: Request, maxBytes = UNREAD_BODY_MAX_BYTES, maxMs = UNREAD_BODY_MAX_MS): Promise<'none' | 'read' | 'left'> {
  const body = req.body
  if (!body || req.bodyUsed || body.locked) return 'none'
  if (Number(req.headers.get('content-length') ?? '0') > maxBytes) return 'left'
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), maxMs)
  })
  try {
    const reader = body.getReader()
    let total = 0
    for (;;) {
      const next = await Promise.race([reader.read(), late])
      if (next !== 'late' && next.done) return 'read'
      if (next !== 'late') total += next.value.length
      if (next === 'late' || total > maxBytes) {
        // Not awaited: a caller who stopped sending must not hold the answer.
        reader.cancel().catch(() => {})
        return 'left'
      }
    }
  } catch {
    return 'left'
  } finally {
    clearTimeout(timer)
  }
}
