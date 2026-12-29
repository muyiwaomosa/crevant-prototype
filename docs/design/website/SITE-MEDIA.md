# Homepage pictures: the site-media bucket

The homepage pictures (four app screens with sample data and five
AI-generated photos of fictional people) are never committed to this public
repository. They are served from a public Supabase Storage bucket named
`site-media`, in a folder per version (`v1`).

The page asks the site itself for `/media/site/v1/<file>.webp`, and
`vercel.json` forwards that path by host: `www.splitpost.ca` to the Production
(waitlist) project's bucket, Vercel Previews to the Staging project's. Both
need the same files. The security headers and the public bundle name no
Supabase Storage address.

The register of approved files (name, size, SHA-256) is
`src/public/landing/media.ts`.

## Founder steps (one time per version)

1. Check the files you received before uploading:
   `node scripts/check-site-media.mjs --dir <folder>`
2. In the Supabase dashboard of the Production (waitlist) project, open
   Storage, create a bucket named `site-media`, and make it **public**. Leave
   every other setting at its default. Add no policies: a public bucket serves
   files to anyone without one, and uploads stay limited to the dashboard.
3. In that bucket, create the folder `v1` and upload the 20 files into it.
4. Repeat steps 2 and 3 in the Staging project, so Previews show the pictures.
5. Confirm each project serves exactly the approved files:
   `node scripts/check-site-media.mjs https://hmrliwoychnqrbbydorg.supabase.co`
   `node scripts/check-site-media.mjs https://kpudeppgokpjhvaqrprn.supabase.co`

Until the files are uploaded, the pages still work; the pictures are simply
missing.

## Changing a picture

Never replace a file in place. Make a new version folder (`v2`), upload the
full set, update the register and `SITE_MEDIA_VERSION` in `media.ts` in the
same pull request, and run the check again.
