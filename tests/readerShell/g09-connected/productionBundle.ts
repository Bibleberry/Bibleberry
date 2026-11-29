import { readFile, mkdtemp, rm, stat } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, loadConfigFromFile, type Plugin, type PluginOption } from 'vite'
// The reviewed staging release profile is the single source of the R06 build flags and module audit.
import { assertReaderModules, flags as releaseFlags } from '../../../scripts/release/r06-staging-profile.mjs'

/**
 * Saffron Pavilion (Issue #328 / WP-09b): production-bundle harness for connected G09 acceptance.
 *
 * Every other R06 browser spec runs the Vite dev server. This harness builds and serves
 * **production bundles** so the G09 journeys exercise the code a reader would load:
 *
 * - `r06`: production-mode build with the release profile's exact `VITE_*` flags
 *   (`scripts/release/r06-staging-profile.mjs`), the same two fail-closed module substitutions
 *   as `scripts/release/r06-client-build.mjs`, the DOM inspector removed, and the release
 *   profile's rendered-module audit.
 * - `legacy`: the ordinary flag-off production build (`vite build` defaults), for regression.
 *
 * Set `R06_G09_ARTIFACT_DIR` to the `dist/` folder of a verified preflight artifact
 * (`node scripts/release/r06-preflight.mjs build …`) to run the same journeys against
 * those exact bytes instead of building in-process.
 *
 * The static server mirrors the staging Worker's `not_found_handling: single-page-application`.
 * It answers unmocked `/api/*` with a neutral 404. Specs supply gateway-shaped synthetic
 * fixtures with `page.route`. Nothing here calls Sanity, Cloudflare or any remote host.
 */

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')

// Mirrors `disabledModules` in scripts/release/r06-client-build.mjs. The drift guard below fails
// the build when the release tool's boundary changes without this harness being reviewed.
const disabledModules = new Map([
  ['src/App.tsx', 'export default function DisabledLegacyReader() { throw new Error("R06 is required for this build.") }'],
  ['src/cms/reader/catalogProvider.ts', `export const defaultPublishedCatalogProvider = {
    async loadCatalog() { return { status: 'requestError', message: 'Only the release gateway is available.' } }
  }`],
])

async function assertReleaseBoundaryUnchanged() {
  const tool = await readFile(join(repositoryRoot, 'scripts/release/r06-client-build.mjs'), 'utf8')
  const declared = [...tool.matchAll(/\['(src\/[^']+)'/g)].map(match => match[1]).sort()
  const mirrored = [...disabledModules.keys()].sort()
  if (JSON.stringify(declared) !== JSON.stringify(mirrored)) {
    throw new Error(
      `r06-client-build.mjs disables ${JSON.stringify(declared)}, but the G09 harness mirrors ` +
        `${JSON.stringify(mirrored)}. Review tests/readerShell/g09-connected/productionBundle.ts.`,
    )
  }
}

function releaseBoundary(): Plugin {
  const replaced = new Set<string>()
  return {
    name: 'g09-r06-release-boundary',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.startsWith('.')) return
      const file = relative(repositoryRoot, resolve(dirname(importer), source)).split(sep).join('/')
      if (disabledModules.has(file)) {
        replaced.add(file)
        return '\0g09-disabled:' + file
      }
    },
    load(id) {
      if (id.startsWith('\0g09-disabled:')) return disabledModules.get(id.slice('\0g09-disabled:'.length))
    },
    generateBundle(_options, bundle) {
      if (replaced.size !== disabledModules.size) {
        throw new Error('The R06 release boundary no longer matches the source. Review the G09 harness.')
      }
      const modules = Object.values(bundle).flatMap(item =>
        item.type === 'chunk'
          ? Object.entries(item.modules)
              .filter(([, info]) => info.renderedLength > 0)
              .map(([id]) => relative(repositoryRoot, id).split(sep).join('/'))
          : [],
      )
      assertReaderModules(modules)
    },
  }
}

function envDefines(values: Readonly<Record<string, string>>) {
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [`import.meta.env.${name}`, JSON.stringify(value)]),
  )
}

export type BundleProfile = 'r06' | 'legacy'

async function buildBundle(profile: BundleProfile, outDir: string) {
  const loaded = await loadConfigFromFile(
    { command: 'build', mode: 'production' },
    join(repositoryRoot, 'vite.config.ts'),
    repositoryRoot,
  )
  if (!loaded) throw new Error('Could not load vite.config.ts')
  const plugins = (loaded.config.plugins ?? []).flat(Infinity as 1) as PluginOption[]
  const appPlugins = plugins.filter(
    plugin => !(plugin && typeof plugin === 'object' && 'name' in plugin && plugin.name === 'vite-plugin-inspect-dom-simple'),
  )
  if (appPlugins.length === plugins.length) {
    throw new Error('vite.config.ts no longer lists the DOM inspector plugin. Review the G09 harness.')
  }
  if (profile === 'r06') await assertReleaseBoundaryUnchanged()
  await build({
    ...loaded.config,
    root: repositoryRoot,
    // The release tool builds with base '/'; the ordinary build keeps the configured base.
    base: profile === 'r06' ? '/' : loaded.config.base,
    configFile: false,
    envFile: false,
    mode: 'production',
    logLevel: 'error',
    cacheDir: join(repositoryRoot, 'node_modules', `.vite-g09-${profile}`),
    // Flags are compile-time constants. `define` keeps them out of process.env so the dev-server
    // specs that share this Playwright worker never inherit them.
    define: envDefines(
      profile === 'r06'
        ? releaseFlags
        : { VITE_ENABLE_R06_SHELL: 'false', VITE_RELEASE_GATEWAY_ORIGIN: '', VITE_GATEWAY_ORIGIN: '' },
    ),
    plugins: profile === 'r06' ? [releaseBoundary(), ...appPlugins] : appPlugins,
    build: { outDir, emptyOutDir: true, sourcemap: false, reportCompressedSize: false },
  })
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

function serveStatic(directory: string) {
  const root = resolve(directory)
  const server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
    if (pathname.startsWith('/api/')) {
      // A spec must supply each gateway response it relies on. Unmocked API calls stay neutral.
      response.writeHead(404, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ ok: false, error: 'Not found' }))
      return
    }
    let file = resolve(root, '.' + pathname)
    if (!file.startsWith(root + sep) && file !== root) {
      response.writeHead(400)
      response.end()
      return
    }
    try {
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html')
    } catch {
      // Single-page-application fallback, as configured for the staging Worker assets.
      file = join(root, 'index.html')
    }
    try {
      const body = await readFile(file)
      response.writeHead(200, { 'content-type': contentTypes[extname(file)] ?? 'application/octet-stream' })
      response.end(body)
    } catch {
      response.writeHead(404)
      response.end()
    }
  })
  return new Promise<{ server: Server; url: string }>((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('G09 bundle server did not bind a port'))
        return
      }
      resolvePromise({ server, url: `http://127.0.0.1:${address.port}/` })
    })
  })
}

export interface ServedBundle {
  readonly profile: BundleProfile
  /** `in-process release-profile build`, `in-process ordinary build` or the artifact directory. */
  readonly source: string
  readonly url: string
  close(): Promise<void>
}

export async function serveProductionBundle(profile: BundleProfile): Promise<ServedBundle> {
  const artifactDir = profile === 'r06' ? process.env.R06_G09_ARTIFACT_DIR : undefined
  let directory: string
  let cleanup: string | undefined
  if (artifactDir) {
    directory = resolve(artifactDir)
    await stat(join(directory, 'index.html'))
  } else {
    cleanup = await mkdtemp(join(tmpdir(), `bibleberry-g09-${profile}-`))
    directory = cleanup
    await buildBundle(profile, directory)
  }
  const { server, url } = await serveStatic(directory)
  return {
    profile,
    source: artifactDir
      ? `artifact ${directory}`
      : profile === 'r06'
        ? 'in-process release-profile build'
        : 'in-process ordinary build',
    url,
    async close() {
      await new Promise<void>(resolveClose => server.close(() => resolveClose()))
      if (cleanup) await rm(cleanup, { recursive: true, force: true })
    },
  }
}
