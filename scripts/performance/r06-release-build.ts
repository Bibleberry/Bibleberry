import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { flags as r06ReleaseFlags } from '../release/r06-staging-profile.mjs';

export const R06_RELEASE_FLAGS = r06ReleaseFlags;

export type R06BuildFileAsset = {
  file: string;
  bytes: number;
  gzipBytes: number;
  brotliBytes: number;
  sha256: string;
};

export type R06ChunkModuleGroup = {
  group: string;
  renderedBytes: number;
};

export type R06ChunkAudit = {
  file: string;
  isEntry: boolean;
  isDynamicEntry: boolean;
  bytes: number;
  gzipBytes: number;
  brotliBytes: number;
  imports: string[];
  dynamicImports: string[];
  moduleCount: number;
  topModuleGroups: R06ChunkModuleGroup[];
};

export type R06GuestShelfAudit = {
  hasMixedStaticDynamicWarning: boolean;
  shelfChunkFiles: string[];
  shelfModuleCount: number;
  shelfRenderedBytes: number;
  shelfModules: Array<{
    file: string;
    chunk: string;
    renderedBytes: number;
  }>;
};

export type R06BundleAnalysis = {
  chunks: R06ChunkAudit[];
  largeChunksOver500kB: Array<{ file: string; bytes: number; gzipBytes: number; brotliBytes: number }>;
  rollupWarnings: string[];
  guestShelfAudit: R06GuestShelfAudit;
};

export type R06ProductionBuildSummary = {
  mode: 'production-r06-release';
  channel: 'r06-staging-guest';
  totalDistBytes: number;
  totalDistGzipBytes: number;
  totalDistBrotliBytes: number;
  fileCount: number;
  allFiles: R06BuildFileAsset[];
  initialEntryAssets: R06BuildFileAsset[];
  initialEntryTotals: {
    rawBytes: number;
    gzipBytes: number;
    brotliBytes: number;
    jsRawBytes: number;
    jsGzipBytes: number;
    jsBrotliBytes: number;
    cssRawBytes: number;
    cssGzipBytes: number;
    cssBrotliBytes: number;
  };
  bundleAnalysis: R06BundleAnalysis;
};

const ANALYSIS_FILENAME = '.r06-bundle-analysis.json';

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function listFiles(directory: string): Promise<string[]> {
  const entries = await fs.readdir(directory, { withFileTypes: true });
  const paths = await Promise.all(entries.map(entry => {
    const fullPath = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(fullPath) : [fullPath];
  }));
  return paths.flat();
}

function toPosixRelative(rootDir: string, filePath: string): string {
  return path.relative(rootDir, filePath).split(path.sep).join('/');
}

/**
 * Builds the actual guest-only R06 release artifact into `outDir` using the exact
 * flags, module boundaries, stripped DOM inspector, favicon/_headers packaging, and
 * `assertReaderModules` / `assertReaderFiles` guards from `scripts/release/r06-client-build.mjs`
 * and `scripts/release/r06-staging-profile.mjs`, while capturing Rollup chunk/module
 * diagnostics for R21 performance analysis.
 */
export async function buildR06ReleaseReader(outDir: string): Promise<R06BundleAnalysis> {
  const analysisPath = path.join(path.dirname(outDir), `${path.basename(outDir)}-${ANALYSIS_FILENAME}`);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('VITE_')));

  const buildScript = `
    import { copyFile, lstat, readFile, readdir, writeFile } from 'node:fs/promises';
    import { dirname, join, relative, resolve } from 'node:path';
    import { brotliCompressSync, gzipSync } from 'node:zlib';
    import { build, loadConfigFromFile } from 'vite';
    import { assertReaderFiles, assertReaderModules, eagerReaderShell } from './scripts/release/r06-staging-profile.mjs';

    const root = process.cwd();
    const outDir = process.argv[1];
    const analysisPath = process.argv[2];

    const disabledModules = new Map([
      ['src/App.tsx', 'export default function DisabledLegacyReader() { throw new Error("R06 is required for this build.") }'],
      ['src/cms/reader/catalogProvider.ts', \`export const defaultPublishedCatalogProvider = {
        async loadCatalog() { return { status: 'requestError', message: 'Only the release gateway is available.' } }
      }\`],
    ]);
    const replaced = new Set();
    const rollupWarnings = [];
    const chunks = [];
    const shelfModules = [];

    function moduleGroup(relId) {
      if (relId.startsWith('node_modules/')) {
        const parts = relId.split('/');
        return parts[1]?.startsWith('@') ? parts.slice(0, 3).join('/') : parts.slice(0, 2).join('/');
      }
      if (relId.startsWith('src/')) {
        const parts = relId.split('/');
        return parts.slice(0, Math.min(3, parts.length)).join('/');
      }
      return relId.replace(/^\\0+/, '');
    }

    const boundary = {
      name: 'r06-staging-reader-boundary',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer || !source.startsWith('.')) return;
        const file = relative(root, resolve(dirname(importer), source));
        if (disabledModules.has(file)) {
          replaced.add(file);
          return '\\0r06-disabled:' + file;
        }
      },
      load(id) {
        if (id.startsWith('\\0r06-disabled:')) return disabledModules.get(id.slice('\\0r06-disabled:'.length));
      },
      generateBundle(_options, bundle) {
        if (replaced.size !== disabledModules.size) {
          throw new Error('Review the R06 build boundaries after the source change.');
        }
        const modules = Object.values(bundle).flatMap(item => item.type === 'chunk'
          ? Object.entries(item.modules).filter(([, info]) => info.renderedLength > 0).map(([id]) => relative(root, id))
          : []);
        assertReaderModules(modules);

        for (const [fileName, item] of Object.entries(bundle)) {
          if (item.type !== 'chunk') continue;
          const buf = Buffer.from(item.code, 'utf8');
          const groups = new Map();
          let moduleCount = 0;
          for (const [id, info] of Object.entries(item.modules)) {
            if (info.renderedLength <= 0) continue;
            moduleCount += 1;
            const rel = relative(root, id).split('\\\\').join('/');
            if (/^src\\/(?:shelf|shelfPersistence|components\\/shelf)\\//.test(rel)) {
              shelfModules.push({ file: rel, chunk: fileName, renderedBytes: info.renderedLength });
            }
            const group = moduleGroup(rel);
            groups.set(group, (groups.get(group) ?? 0) + info.renderedLength);
          }
          chunks.push({
            file: fileName,
            isEntry: item.isEntry,
            isDynamicEntry: item.isDynamicEntry,
            bytes: buf.byteLength,
            gzipBytes: gzipSync(buf).byteLength,
            brotliBytes: brotliCompressSync(buf).byteLength,
            imports: [...item.imports].sort(),
            dynamicImports: [...item.dynamicImports].sort(),
            moduleCount,
            topModuleGroups: [...groups.entries()]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 15)
              .map(([group, renderedBytes]) => ({ group, renderedBytes })),
          });
        }
      },
    };

    const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' });
    const plugins = loaded?.config.plugins?.flat(Infinity);
    if (!plugins?.some(plugin => plugin.name === 'vite-plugin-inspect-dom-simple')) {
      throw new Error('Review the application Vite configuration before building R06.');
    }

    await build({
      ...loaded.config,
      base: '/',
      configFile: false,
      mode: 'production',
      envFile: false,
      publicDir: false,
      logLevel: 'silent',
      plugins: [boundary, eagerReaderShell(root), ...plugins.filter(plugin => plugin.name !== 'vite-plugin-inspect-dom-simple')],
      build: {
        outDir,
        emptyOutDir: true,
        sourcemap: false,
        rollupOptions: {
          ...loaded.config.build?.rollupOptions,
          onwarn(warning, defaultHandler) {
            const message = typeof warning === 'string' ? warning : warning.message;
            rollupWarnings.push(message);
            void defaultHandler;
          },
        },
      },
    });

    await copyFile('public/favicon.svg', join(outDir, 'favicon.svg'));
    await copyFile('public/_headers', join(outDir, '_headers'));

    async function readArtifactFiles(dir) {
      if (!(await lstat(dir)).isDirectory()) throw new Error('Expected a real build directory.');
      const files = new Map();
      async function walk(prefix) {
        const entries = await readdir(join(dir, prefix), { withFileTypes: true });
        for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : Number(a.name > b.name)))) {
          const name = prefix + entry.name;
          if (entry.isDirectory()) await walk(name + '/');
          else if (entry.isFile()) files.set(name, await readFile(join(dir, name)));
        }
      }
      await walk('');
      return files;
    }

    assertReaderFiles(await readArtifactFiles(outDir));

    chunks.sort((a, b) => b.bytes - a.bytes);
    shelfModules.sort((a, b) => b.renderedBytes - a.renderedBytes);
    const shelfChunkFiles = [...new Set(shelfModules.map(item => item.chunk))].sort();
    const hasMixedStaticDynamicWarning = rollupWarnings.some(warning =>
      /shelf/i.test(warning) && /dynamically imported/i.test(warning) && /statically imported/i.test(warning),
    );

    const analysis = {
      chunks,
      largeChunksOver500kB: chunks
        .filter(chunk => chunk.bytes > 500_000)
        .map(({ file, bytes, gzipBytes, brotliBytes }) => ({ file, bytes, gzipBytes, brotliBytes })),
      rollupWarnings,
      guestShelfAudit: {
        hasMixedStaticDynamicWarning,
        shelfChunkFiles,
        shelfModuleCount: shelfModules.length,
        shelfRenderedBytes: shelfModules.reduce((sum, item) => sum + item.renderedBytes, 0),
        shelfModules,
      },
    };
    await writeFile(analysisPath, JSON.stringify(analysis, null, 2), 'utf8');
  `;

  try {
    await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '--eval', buildScript, outDir, analysisPath],
      { env: { ...env, ...R06_RELEASE_FLAGS, NODE_ENV: 'production' } },
    );
    const raw = await fs.readFile(analysisPath, 'utf8');
    return JSON.parse(raw) as R06BundleAnalysis;
  } catch (error) {
    const details = error as { stderr?: string; message?: string };
    throw new Error(`R06 guest release production build failed: ${details.stderr || details.message}`, { cause: error });
  } finally {
    await fs.rm(analysisPath, { force: true });
  }
}

export async function inspectR06ReleaseBuild(
  outputDirectory: string,
  bundleAnalysis: R06BundleAnalysis,
): Promise<R06ProductionBuildSummary> {
  const files = (await listFiles(outputDirectory)).sort();
  const index = await fs.readFile(path.join(outputDirectory, 'index.html'), 'utf8');
  const entryPaths = [
    ...index.matchAll(/<script[^>]+src="([^"]+)"/g),
    ...index.matchAll(/<link[^>]+href="([^"]+\.css)"/g),
  ].map(match => path.join(outputDirectory, match[1].replace(/^(?:\.\/|\/)/, '')));

  const inspectFile = async (file: string): Promise<R06BuildFileAsset> => {
    const content = await fs.readFile(file);
    return {
      file: toPosixRelative(outputDirectory, file),
      bytes: content.byteLength,
      gzipBytes: gzipSync(content).byteLength,
      brotliBytes: brotliCompressSync(content).byteLength,
      sha256: sha256(content),
    };
  };

  const entryFiles = await Promise.all(entryPaths.map(inspectFile));
  const allFiles = await Promise.all(files.map(inspectFile));
  const fileByPath = new Map(allFiles.map(file => [file.file, file]));

  // Align chunk byte counts with final on-disk emitted files (post-Vite asset transforms).
  const alignedChunks = bundleAnalysis.chunks.map(chunk => {
    const disk = fileByPath.get(chunk.file);
    return disk
      ? { ...chunk, bytes: disk.bytes, gzipBytes: disk.gzipBytes, brotliBytes: disk.brotliBytes }
      : chunk;
  });
  const alignedAnalysis: R06BundleAnalysis = {
    ...bundleAnalysis,
    chunks: alignedChunks,
    largeChunksOver500kB: alignedChunks
      .filter(chunk => chunk.bytes > 500_000)
      .map(({ file, bytes, gzipBytes, brotliBytes }) => ({ file, bytes, gzipBytes, brotliBytes })),
  };

  const jsEntries = entryFiles.filter(f => f.file.endsWith('.js'));
  const cssEntries = entryFiles.filter(f => f.file.endsWith('.css'));

  return {
    mode: 'production-r06-release',
    channel: 'r06-staging-guest',
    totalDistBytes: allFiles.reduce((sum, file) => sum + file.bytes, 0),
    totalDistGzipBytes: allFiles.reduce((sum, file) => sum + file.gzipBytes, 0),
    totalDistBrotliBytes: allFiles.reduce((sum, file) => sum + file.brotliBytes, 0),
    fileCount: allFiles.length,
    allFiles,
    initialEntryAssets: entryFiles,
    initialEntryTotals: {
      rawBytes: entryFiles.reduce((sum, file) => sum + file.bytes, 0),
      gzipBytes: entryFiles.reduce((sum, file) => sum + file.gzipBytes, 0),
      brotliBytes: entryFiles.reduce((sum, file) => sum + file.brotliBytes, 0),
      jsRawBytes: jsEntries.reduce((sum, file) => sum + file.bytes, 0),
      jsGzipBytes: jsEntries.reduce((sum, file) => sum + file.gzipBytes, 0),
      jsBrotliBytes: jsEntries.reduce((sum, file) => sum + file.brotliBytes, 0),
      cssRawBytes: cssEntries.reduce((sum, file) => sum + file.bytes, 0),
      cssGzipBytes: cssEntries.reduce((sum, file) => sum + file.gzipBytes, 0),
      cssBrotliBytes: cssEntries.reduce((sum, file) => sum + file.brotliBytes, 0),
    },
    bundleAnalysis: alignedAnalysis,
  };
}
