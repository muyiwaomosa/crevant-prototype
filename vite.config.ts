import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
// @ts-expect-error: plain ES module helpers shared with the build scripts
import { indexingFlags, robotsTxt, sitemapXml } from './scripts/indexing.mjs'
// @ts-expect-error: plain ES module helpers shared with the build scripts
import { POLICY_REVIEW_DIR, POLICY_REVIEW_MODULE, policyReviewBuild } from './scripts/policy-review.mjs'
// @ts-expect-error: plain ES module helpers shared with the build scripts
import { loadProjectRefs } from './scripts/supabase-projects.mjs'
// @ts-expect-error: plain ES module helper shared with the build scripts
import { stagingPreviewBuild } from './scripts/staging-preview.mjs'

/** Browser variables the public site build must never contain. */
const SITE_EXCLUDED_ENV = ['VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY']

/**
 * `vite build --mode site` builds the public site only (src/site/main.tsx):
 * the landing page, /join, /privacy and /pilot-access, with no member pages
 * and no Supabase settings. scripts/check-site-bundle.mjs then inspects the
 * output. Every other mode builds the full app from src/main.tsx, as before.
 *
 * Every build also gets a robots meta tag and robots.txt. They say "noindex"
 * and disallow everything, except in an approved Production build of the
 * public site with indexing approved (scripts/indexing.mjs).
 */
function publicSiteBuild(): Plugin[] {
  let site = false
  let flags = { productionSite: false, allowIndexing: false }
  let memberApp = false
  let policyReview = false
  const build: Plugin = {
    name: 'crevant-public-site-build',
    config(_config, env) {
      site = env.mode === 'site'
      // Runs before Vite reads environment variables, so these never reach
      // the site bundle, whatever the build environment has set.
      if (site) for (const k of SITE_EXCLUDED_ENV) delete process.env[k]
      flags = indexingFlags(process.env, site ? 'site' : 'app')
      // Member-only routing on every address (scripts/build.mjs sets this only
      // in the splitpost-app project). Never in the public site build.
      memberApp = !site && (process.env.CREVANT_MEMBER_APP_BUILD || '').trim() === 'true'
      // Staging review texts of the member documents (scripts/policy-review.mjs): only in a full app build that
      // isn't for Vercel Production and points at the staging Supabase project. Everywhere else they are dead code.
      policyReview = policyReviewBuild({ ...loadEnv(env.mode, process.cwd(), 'VITE_'), ...process.env }, site ? 'site' : 'app', loadProjectRefs().staging)
      return {
        define: {
          __CREVANT_PRODUCTION_SITE__: JSON.stringify(flags.productionSite),
          __CREVANT_ALLOW_INDEXING__: JSON.stringify(flags.allowIndexing),
          __CREVANT_MEMBER_APP_BUILD__: JSON.stringify(memberApp),
          __CREVANT_POLICY_REVIEW__: JSON.stringify(policyReview),
          // SP-PRODUCT-005: the Staging-only My Split sample preview (scripts/staging-preview.mjs); false in Production.
          __CREVANT_STAGING_PREVIEW__: JSON.stringify(stagingPreviewBuild(process.env, site ? 'site' : 'app')),
        },
      }
    },
    // 'pre': switch the entry before Vite bundles the scripts index.html names.
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const robots = `<meta name="robots" content="${flags.allowIndexing ? 'index, follow' : 'noindex'}" />`
        // Which commit this page was built from (Vercel sets the variable), so
        // anyone can check a deployment is the latest: View Source, or
        // document.querySelector('meta[name="splitpost-commit"]').content
        const sha = (process.env.VERCEL_GIT_COMMIT_SHA || '').trim().toLowerCase()
        const commit = `<meta name="splitpost-commit" content="${/^[0-9a-f]{7,40}$/.test(sha) ? sha.slice(0, 7) : 'local'}" />`
        // A member app build says so in its page, so scripts/check-member-app-bundle.mjs
        // can confirm member-only routing was compiled in.
        const member = memberApp ? '<meta name="crevant-build" content="member-app" />\n    ' : ''
        if (!site) return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    ${member}${robots}\n    ${commit}`)
        const out = html
          .replace('<script type="module" src="/src/main.tsx"></script>', '<script type="module" src="/src/site/main.tsx"></script>')
          .replace(
            '<meta charset="UTF-8" />',
            `<meta charset="UTF-8" />\n    <meta name="crevant-build" content="public-site" />\n    ${robots}\n    ${commit}`,
          )
        if (!out.includes('/src/site/main.tsx')) throw new Error('public site build: could not switch index.html to the site entry')
        return out
      },
    },
    // public/sw.js is the members' notification listener: no part of the public site.
    writeBundle(options) {
      if (site && options.dir) rmSync(join(options.dir, 'sw.js'), { force: true })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robotsTxt(flags.allowIndexing) })
      if (flags.allowIndexing) this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemapXml() })
    },
  }
  // A member app build serves only sign in and the members area, so its page
  // asks for the members area's code (src/app/MemberRoutes.tsx, loaded on
  // demand elsewhere) alongside the main bundle instead of after it.
  const memberPreload: Plugin = {
    name: 'crevant-member-area-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!memberApp || !ctx.bundle) return
        const chunks = Object.values(ctx.bundle).filter((c) => c.type === 'chunk')
        const routes = chunks.find((c) => c.type === 'chunk' && c.name === 'MemberRoutes')
        if (!routes || routes.type !== 'chunk') throw new Error('member app build: the members area chunk (MemberRoutes) was not found')
        const entries = new Set(chunks.filter((c) => c.type === 'chunk' && c.isEntry).map((c) => c.fileName))
        const files = [routes.fileName, ...routes.imports].filter((f) => !entries.has(f) && !html.includes(`/${f}`))
        return files.map((f) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `/${f}` }, injectTo: 'head' as const }))
      },
    },
  }
  // The Staging review texts of the member documents (scripts/policy-review.mjs), as one module that src/public/policies
  // /served.ts imports. In a Staging build it globs the review folder; in every other build it is an empty map and
  // never mentions the folder, so no review text is in the bundle, not even as an unreferenced chunk.
  const policyReviewTexts: Plugin = {
    name: 'crevant-policy-review-texts',
    resolveId(id) {
      return id === POLICY_REVIEW_MODULE ? `\0${POLICY_REVIEW_MODULE}` : undefined
    },
    load(id) {
      if (id !== `\0${POLICY_REVIEW_MODULE}`) return undefined
      return policyReview
        ? `export default import.meta.glob('/${POLICY_REVIEW_DIR}/*.md', { query: '?raw', import: 'default' })\n`
        : 'export default {}\n'
    },
  }
  return [build, memberPreload, policyReviewTexts]
}

export default defineConfig({
  plugins: [react(), tailwindcss(), publicSiteBuild()],
  // Local preview only: lets the browser tests (scripts/e2e/public-site.sh)
  // load a build at the production address, mapped to this machine.
  preview: { allowedHosts: ['crevant-prototype.vercel.app'] },
})
