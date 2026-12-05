import { argv, env, stderr, stdout } from 'node:process'
import { stagingTarget } from './contract.ts'
import type { Issue } from './contract.ts'
import { previewDelivery } from './delivery.ts'
import type { DeliveryPreview } from './delivery.ts'
import { loadPackage } from './package.ts'
import { applyImport, applyRemoval, planImport, planRemoval, shortDigest, StagingError } from './staging.ts'
import type { ImportPlan, RemovalPlan } from './staging.ts'

const usage = `Usage: node --experimental-strip-types scripts/contentImport/cli.ts COMMAND PACKAGE_DIR [options]

Commands
  check  PACKAGE_DIR [--at ISO_INSTANT]   Offline: validate the package and preview reader delivery.
  apply  PACKAGE_DIR [--confirm DIGEST]   Staging: show the import plan; with --confirm, write it.
  remove PACKAGE_DIR [--confirm DIGEST]   Staging: show what this package owns; with --confirm, delete it.

Options
  --json   Print the full report as JSON.

apply and remove need SANITY_WRITE_TOKEN in the environment and only ever target ${stagingTarget.projectId}/${stagingTarget.dataset}.
`

type Parsed = { command: 'check' | 'apply' | 'remove'; dir: string; at?: string; confirm?: string; json: boolean }

export function parseArguments(args: readonly string[]): Parsed | { error: string } {
  for (const arg of args) {
    if (/^--?(?:token|auth|key|secret)/i.test(arg) || /^sk[a-zA-Z0-9]{20,}/.test(arg)) {
      return { error: 'Do not pass credentials as arguments. Set SANITY_WRITE_TOKEN in the environment.' }
    }
  }
  const [command, dir, ...rest] = args
  if (command !== 'check' && command !== 'apply' && command !== 'remove') return { error: usage }
  if (!dir || dir.startsWith('-')) return { error: usage }
  const parsed: Parsed = { command, dir, json: false }
  for (let index = 0; index < rest.length; index += 1) {
    const option = rest[index]
    if (option === '--json') parsed.json = true
    else if (option === '--at' && command === 'check' && rest[index + 1]) parsed.at = rest[++index]
    else if (option === '--confirm' && command !== 'check' && rest[index + 1]) parsed.confirm = rest[++index]
    else return { error: `Unknown or incomplete option: ${option}\n\n${usage}` }
  }
  return parsed
}

const line = (text = '') => stdout.write(`${text}\n`)
const listIssues = (title: string, issues: readonly Issue[]) => {
  if (!issues.length) return
  line(title)
  for (const issue of issues) line(`  - ${issue.path}: ${issue.message}`)
}

function printPreview(preview: DeliveryPreview) {
  line(`Delivery preview (gateway validators, evaluated at ${preview.evaluatedAt})`)
  for (const month of preview.months) {
    const slots = month.afterRelease.slots
    const count = (status: string) => slots.filter(slot => slot.status === status).length
    line(`  ${month.id} "${month.title}" — ${month.contract}, ${month.publicationStatus}`)
    if (month.previewOpensAt) line(`    preview opens ${month.previewOpensAt}${month.preview && !month.preview.ok ? ` — NOT delivered (${month.preview.reason})` : ''}`)
    if (month.opensAt) line(`    month opens   ${month.opensAt}; fully released ${month.fullyReleasedAt}`)
    line(month.afterRelease.ok
      ? `    after release: ${count('available')} available, ${count('break')} break(s), ${count('withdrawn')} withdrawn, ${count('unavailable')} unavailable`
      : `    after release: month NOT delivered (${month.afterRelease.reason})`)
    line(month.now.ok ? `    at evaluation time: ${month.now.phase}, ${month.now.available} available` : `    at evaluation time: not delivered (${month.now.reason})`)
    for (const note of month.notes) line(`    note: ${note}`)
  }
  for (const challenge of preview.standaloneChallenges) {
    line(`  standalone ${challenge.id}: ${challenge.ok ? 'delivered now' : `not delivered now (${challenge.reason})`}`)
  }
  for (const reading of preview.foundations) {
    line(`  foundation ${reading.id}: ${reading.ok
      ? 'delivered'
      : reading.reason === 'held' || reading.reason === 'withdrawn'
        ? `not delivered (${reading.reason}, intentional)`
        : `NOT delivered (${reading.reason})`}`)
  }
  for (const article of preview.news) line(`  news ${article.id} (${article.publishOnDate}): ${article.ok ? 'delivered' : `NOT delivered (${article.reason})`}`)
  if (preview.problems.length) {
    line('Problems')
    for (const problem of preview.problems) line(`  - ${problem}`)
  }
}

function printPlan(plan: ImportPlan) {
  const count = (kind: string) => plan.actions.filter(action => action.kind === kind).length
  line(`Import plan for ${plan.packageId} → ${plan.target.projectId}/${plan.target.dataset}`)
  line(`  ${count('create')} create, ${count('update')} update, ${count('unchanged')} unchanged, ${count('blocked')} blocked; `
    + `${plan.assets.filter(asset => !asset.existingAssetId).length} image(s) to upload`)
  for (const action of plan.actions) {
    if (action.kind === 'update') line(`  update ${action.id}: ${action.changedFields.join(', ')}`)
  }
  if (plan.blocked.length) {
    line('Blocked — nothing will be written until these are resolved:')
    for (const reason of plan.blocked) line(`  - ${reason}`)
    return
  }
  line(`To write exactly this plan, run the same command with --confirm ${shortDigest(plan.digest)}`)
}

function printRemoval(plan: RemovalPlan) {
  line(`Removal plan for ${plan.packageId}: ${plan.remove.length} document(s) to delete, ${plan.alreadyAbsent.length} already absent; images are kept`)
  if (plan.blocked.length) {
    line('Blocked:')
    for (const reason of plan.blocked) line(`  - ${reason}`)
    return
  }
  line(`To delete exactly these documents, run the same command with --confirm ${shortDigest(plan.digest)}`)
}

export async function run(args: readonly string[], environment: Record<string, string | undefined>): Promise<number> {
  const parsed = parseArguments(args)
  if ('error' in parsed) {
    stderr.write(`${parsed.error}\n`)
    return 2
  }
  const loaded = await loadPackage(parsed.dir)
  if (!loaded.ok) {
    if (parsed.json) line(JSON.stringify({ ok: false, issues: loaded.issues, warnings: loaded.warnings }, null, 2))
    else {
      listIssues('Package problems', loaded.issues)
      listIssues('Warnings', loaded.warnings)
    }
    return 1
  }
  const pkg = loaded.package

  try {
    if (parsed.command === 'check') {
      const now = parsed.at ? Date.parse(parsed.at) : Date.now()
      if (!Number.isFinite(now)) {
        stderr.write('--at must be an ISO instant such as 2026-12-01T12:00:00Z\n')
        return 2
      }
      const preview = previewDelivery(pkg, stagingTarget, now)
      if (parsed.json) {
        line(JSON.stringify({ ok: preview.problems.length === 0, packageId: pkg.packageId, packageDigest: pkg.digest, warnings: loaded.warnings, preview }, null, 2))
      } else {
        line(`Package ${pkg.packageId}: ${pkg.documents.length} documents, ${pkg.assets.size} image(s), digest ${shortDigest(pkg.digest)}`)
        listIssues('Warnings', loaded.warnings)
        printPreview(preview)
      }
      return preview.problems.length ? 1 : 0
    }

    if (parsed.command === 'apply') {
      if (!parsed.confirm) {
        const plan = await planImport(pkg, { env: environment })
        if (parsed.json) line(JSON.stringify(plan, null, 2))
        else printPlan(plan)
        return plan.blocked.length ? 1 : 0
      }
      const result = await applyImport(pkg, parsed.confirm, { env: environment })
      if (parsed.json) line(JSON.stringify(result, null, 2))
      else {
        line(`Wrote ${result.written.length} document(s) and uploaded ${result.uploadedAssets.length} image(s) to ${stagingTarget.dataset}.`)
        line(`Readback: ${result.readback.verified} verified${result.readback.mismatched.length ? `, MISMATCHED: ${result.readback.mismatched.join(', ')}` : ''}.`)
      }
      return result.readback.mismatched.length ? 1 : 0
    }

    if (!parsed.confirm) {
      const plan = await planRemoval(pkg, { env: environment })
      if (parsed.json) line(JSON.stringify(plan, null, 2))
      else printRemoval(plan)
      return plan.blocked.length ? 1 : 0
    }
    const removal = await applyRemoval(pkg, parsed.confirm, { env: environment })
    if (parsed.json) line(JSON.stringify(removal, null, 2))
    else line(`Removed ${removal.removed.length} document(s); still present: ${removal.stillPresent.length ? removal.stillPresent.join(', ') : 'none'}.`)
    return removal.stillPresent.length ? 1 : 0
  } catch (error) {
    if (error instanceof StagingError) {
      stderr.write(`${error.message}\n`)
      return 1
    }
    throw error
  }
}

if (import.meta.url === `file://${argv[1]}`) {
  process.exitCode = await run(argv.slice(2), env)
}
