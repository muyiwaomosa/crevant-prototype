// SP-PRODUCT-007 (visual first, Dec 23): every new original post has a photo or a video; the caption is optional.
// Journeys that publish a post as a step towards something else open photos for members (as Production has them,
// Gate 4) and attach a small generated photo. Nothing here is an image file: the photo is drawn in the page.
'use strict'

/** Opens photo posting to members on the local database, as the founder's gate does (checks, settings, audience). */
function openPhotos(sql) {
  sql("select public.svc_photo_check_record('founder', 600, true, 'journey') from generate_series(1, 6)")
  sql("select ops.set_media_settings('founder', true, 2000000000, 10, 20)")
  sql("select ops.set_photo_audience('founder', 'members', 'OPEN PHOTO POSTING TO ALL MEMBERS')")
}

/** Puts the local photo settings back to their defaults (founder only, off). */
function closePhotos(sql) {
  sql("select ops.set_photo_audience('founder', 'founder')")
  sql("select ops.set_media_settings('founder', false, 2000000000, 10, 20)")
}

/** A JPEG drawn on a canvas in the page (a gradient with a white square). */
const makePhoto = (page, w = 1200, h = 900) =>
  page.evaluate(async ([w, h]) => {
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')
    const grad = g.createLinearGradient(0, 0, w, h)
    grad.addColorStop(0, '#2447a6')
    grad.addColorStop(1, '#f6b888')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#ffffff'
    g.fillRect(w / 3, h / 3, w / 3, h / 3)
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))
    return [...new Uint8Array(await b.arrayBuffer())]
  }, [w, h]).then((a) => Buffer.from(a))

/** Attaches a generated photo in the composer on the page and waits until Publish no longer asks for one. */
async function attachPhoto(page, name = 'journey.jpg') {
  const input = page.getByTestId('media-input').first()
  await input.waitFor({ state: 'attached' })
  await input.setInputFiles({ name, mimeType: 'image/jpeg', buffer: await makePhoto(page) })
  await page.getByRole('img', { name: "The photo you're adding" }).first().waitFor()
  await page.getByTestId('composer-needs-media').waitFor({ state: 'detached' })
}

module.exports = { openPhotos, closePhotos, makePhoto, attachPhoto }
