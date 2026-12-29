import clsx from 'clsx'
import { SITE_MEDIA_FILES, SITE_PICTURES, siteMediaUrl, type SitePictureKey } from '../media'

/**
 * A homepage picture from media.ts, served from the Splitpost Storage
 * bucket at the size the layout needs (srcset), with its width and height
 * set so the layout never jumps while it loads.
 */
export function SitePicture({ id, sizes, className, eager }: { id: SitePictureKey; sizes: string; className?: string; eager?: boolean }) {
  const p = SITE_PICTURES[id]
  const files = p.files.map((f) => ({ f, ...SITE_MEDIA_FILES[f] }))
  const largest = files[files.length - 1]
  return (
    <img
      data-picture={p.id}
      data-kind={p.kind}
      src={siteMediaUrl(largest.f)}
      srcSet={files.length > 1 ? files.map((x) => `${siteMediaUrl(x.f)} ${x.width}w`).join(', ') : undefined}
      sizes={sizes}
      width={largest.width}
      height={largest.height}
      alt={p.alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      className={clsx('block h-auto w-full object-cover', className)}
    />
  )
}

/** An app screen in a phone frame. */
export function Phone({ id, sizes, eager, className }: { id: SitePictureKey; sizes: string; eager?: boolean; className?: string }) {
  return (
    <div className={clsx('relative rounded-[40px] bg-lp-ink p-2 shadow-[0_34px_60px_-30px_rgb(16_26_54/0.55)]', className)}>
      <SitePicture id={id} sizes={sizes} eager={eager} className="rounded-[32px]" />
    </div>
  )
}
