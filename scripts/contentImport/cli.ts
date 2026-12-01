import { env, argv, stderr, stdout } from 'node:process'
import { planImport } from './plan.ts'

const usage = 'Usage: node --experimental-strip-types scripts/contentImport/cli.ts [--dry-run] PACKAGE_DIR'
const args = argv.slice(2)
if (args.length === 1 && args[0] === '--help') {
  stdout.write(usage + '\n')
} else {
  const paths = args[0] === '--dry-run' ? args.slice(1) : args
  if (paths.length !== 1 || paths[0].startsWith('-') || !paths[0]) {
    stderr.write(usage + '\n')
    process.exitCode = 2
  } else {
    try {
      const result = await planImport(paths[0], {
        SANITY_PROJECT_ID: env.SANITY_PROJECT_ID,
        SANITY_DATASET: env.SANITY_DATASET,
      })
      stdout.write(JSON.stringify(result, null, 2) + '\n')
      if (result.packageValidation !== 'passed') process.exitCode = 1
    } catch {
      stderr.write('Could not complete offline package validation.\n')
      process.exitCode = 1
    }
  }
}
