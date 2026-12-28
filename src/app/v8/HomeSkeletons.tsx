// v8 redesign (design_v3), Home: loading shapes for Your Clique, the reactions rails and the feed's colour blocks
// (F30, shared `.v8-skel` styles in designV8.css). Each is one polite status with a name; the shapes are hidden.

/** Your Clique while the member's relationships load: the header and four portrait tiles. */
export function V8CliqueSkeleton() {
  return (
    <div className="v8h-cq v8h-skel-cq" role="status" aria-label="Loading your Clique" data-testid="v8-clique-skeleton">
      <div className="v8-sh" aria-hidden="true">
        <span className="v8-skel" style={{ width: 150, height: 26 }} />
        <span className="v8-skel" style={{ width: 96, height: 16 }} />
      </div>
      <div className="v8h-cq-row" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="v8-skel v8h-skel-tile" />
        ))}
      </div>
    </div>
  )
}

/** A rail of reaction capsules (or Top reaction cards) while its read is on the way. */
export function V8RailSkeleton({ kind, label }: { kind: 'capsules' | 'cards'; label: string }) {
  return (
    <div className="v8h-sec" role="status" aria-label={label} data-testid="v8-rail-skeleton" data-kind={kind}>
      <div className="v8-sh" aria-hidden="true">
        <span className="v8-skel" style={{ width: 170, height: 26 }} />
        <span className="v8-skel" style={{ width: 56, height: 16 }} />
      </div>
      <div className={`v8h-rail ${kind === 'capsules' ? 'v8h-caps' : 'v8h-tops'}`} aria-hidden="true">
        {[0, 1, 2].map((i) =>
          kind === 'capsules' ? (
            <span key={i} className="v8h-skel-cap">
              <span className="v8-skel v8h-skel-pill" />
              <span className="v8-skel" style={{ width: 70, height: 14, margin: '10px auto 0' }} />
            </span>
          ) : (
            <span key={i} className="v8-skel v8h-skel-top" />
          ),
        )}
      </div>
    </div>
  )
}

/** The feed's first cards while Home loads: colour-block shapes (chip, caption lines, picture, counts and React). */
export function V8FeedSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-label="Loading your feed…" data-testid="v8-feed-skeleton">
      {[0, 1].map((i) => (
        <div key={i} className="v8h-skel-card" aria-hidden="true">
          <div className="v8h-skel-head">
            <span className="v8-skel" style={{ width: 170, height: 44, borderRadius: 22 }} />
            <span className="v8-skel" data-round style={{ width: 44, height: 44 }} />
          </div>
          <span className="v8-skel" style={{ width: '82%', height: 26, margin: '18px 8px 8px' }} />
          <span className="v8-skel" style={{ width: '56%', height: 26, margin: '0 8px 14px' }} />
          {i === 0 && <span className="v8-skel" style={{ height: 220, borderRadius: 24 }} />}
          <div className="v8h-skel-head" style={{ marginTop: 12 }}>
            <span className="v8-skel" style={{ flex: 1, height: 46, borderRadius: 23, marginRight: 8 }} />
            <span className="v8-skel" style={{ width: 104, height: 46, borderRadius: 23 }} />
          </div>
        </div>
      ))}
    </div>
  )
}
