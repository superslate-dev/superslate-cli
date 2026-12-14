import {stringifyRepositoryJson} from './core.js'

const EXTRA_BLANK_LINES_RE = /\n{3,}/g
const START_TABLE_ROW_RE = /^\| `apps\/start` .*\n/gm
const START_PARAGRAPH_RE = /^`apps\/start`[\s\S]*?(?:\n\n|\n?(?![\s\S]))/gm
const WORKER_NAME_FIELD_RE = /("name":\s*")[^"]+(")/
const DATABASE_NAME_FIELD_RE = /("database_name":\s*")[^"]+(")/
const BUCKET_NAME_FIELD_RE = /("bucket_name":\s*")[^"]+(")/g

export const EDITION_NAMES = ['web', 'mobile', 'start'] as const

export type EditionName = (typeof EDITION_NAMES)[number]

export type EditionSelection = Record<EditionName, boolean>

export const START_EDITION_PATHS = ['apps/start', '.github/workflows/deploy-start.yml'] as const

export const START_EDITION_OVERLAY = 'apps/start/edition'

export const START_ROOT_CONTRACTS = {
  'ROOT-AGENTS.md': 'AGENTS.md',
  'ROOT-CLAUDE.md': 'CLAUDE.md',
} as const

export const START_ONLY_KEPT_PATHS = [
  'apps/start',
  'apps/site',
  'packages/billing',
  'packages/tsconfig',
  'packages/ui',
  '.github/workflows/deploy-start.yml',
  '.gitignore',
  '.node-version',
  'LICENSE',
  'package.json',
  'bun.lock',
  'bunfig.toml',
  '.oxfmtrc.json',
  '.oxlintrc.json',
  'knip.json',
] as const

export function isEditionName(value: string): value is EditionName {
  return (EDITION_NAMES as readonly string[]).includes(value)
}

export function normalizeEditions(selection: EditionSelection): EditionSelection {
  return {...selection, web: selection.web || selection.mobile}
}

export function hasFoundation(selection: EditionSelection): boolean {
  return normalizeEditions(selection).web
}

export function selectedEditions(selection: EditionSelection): EditionName[] {
  const normalized = normalizeEditions(selection)
  return EDITION_NAMES.filter(name => normalized[name])
}

export function editionVariant(selection: EditionSelection): string {
  const names = selectedEditions(selection)
  if (names.length === 0) throw new Error('An edition variant needs at least one edition.')
  return names.join('-')
}

export const RELEASE_VARIANTS: readonly EditionSelection[] = [
  {web: true, mobile: false, start: false},
  {web: true, mobile: true, start: false},
  {web: false, mobile: false, start: true},
  {web: true, mobile: false, start: true},
  {web: true, mobile: true, start: true},
]

export function selectionFromEditions(editions: readonly string[]): EditionSelection {
  return normalizeEditions({
    web: editions.includes('web'),
    mobile: editions.includes('mobile'),
    start: editions.includes('start'),
  })
}

/**
 * Bun's frozen install fails when the lockfile names a workspace that is no longer on disk or keeps a
 * package nothing reaches, and re-resolving would hand you untested versions. Removal deletes
 * the workspace entries and every package they alone reached, using Bun's nested-key lookup.
 */
export function pruneLockfileWorkspaces(
  content: string,
  removedWorkspaces: readonly string[],
): string {
  if (removedWorkspaces.length === 0) return content
  const lockfile = JSON.parse(content.replace(TRAILING_COMMA_RE, '$1')) as BunLockfile
  for (const workspace of removedWorkspaces) delete lockfile.workspaces[workspace]

  const packages = lockfile.packages
  const resolve = (parent: string, name: string): string | undefined => {
    const path = parent ? packagePathSegments(parent) : []
    for (;;) {
      const key = [...path, name].join('/')
      if (key in packages) return key
      if (path.length === 0) return undefined
      path.pop()
    }
  }

  const reached = new Set<string>()
  const pending: string[] = []
  const reach = (parent: string, names: Record<string, string> | undefined) => {
    for (const name of Object.keys(names ?? {})) {
      const key = resolve(parent, name)
      if (key !== undefined && !reached.has(key)) {
        reached.add(key)
        pending.push(key)
      }
    }
  }
  for (const [path, workspace] of Object.entries(lockfile.workspaces)) {
    if (path && workspace.name && workspace.name in packages) reached.add(workspace.name)
    for (const field of WORKSPACE_DEPENDENCY_FIELDS)
      reach(path ? (workspace.name ?? '') : '', workspace[field])
  }
  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    const metadata = packages[key]?.[2] as Partial<Record<string, DependencyMap>> | undefined
    for (const field of PACKAGE_DEPENDENCY_FIELDS) reach(key, metadata?.[field])
  }

  const removedPackages = new Set(Object.keys(packages).filter(key => !reached.has(key)))
  const remainingNames = new Set(
    [...reached].map(key => packageName(packages[key]?.[0] ?? '')).filter(Boolean),
  )
  return removeLockfileEntries(content, removedWorkspaces, removedPackages, remainingNames)
}

const TRAILING_COMMA_RE = /,(\s*[}\]])/g
const LOCKFILE_PACKAGE_LINE_RE = /^ {4}"((?:[^"\\]|\\.)*)": /
const TRUSTED_LINE_RE = /^ {4}"((?:[^"\\]|\\.)*)",$/
const WORKSPACE_DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const
const PACKAGE_DEPENDENCY_FIELDS = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
] as const

type DependencyMap = Record<string, string>

interface BunLockfile {
  workspaces: Record<
    string,
    {name?: string} & Partial<Record<(typeof WORKSPACE_DEPENDENCY_FIELDS)[number], DependencyMap>>
  >
  packages: Record<string, [string, ...unknown[]]>
}

function packagePathSegments(key: string): string[] {
  const parts = key.split('/')
  const segments: string[] = []
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index]!
    if (part.startsWith('@') && index + 1 < parts.length) {
      segments.push(`${part}/${parts[index + 1]}`)
      index += 1
    } else {
      segments.push(part)
    }
  }
  return segments
}

function packageName(identifier: string): string {
  const at = identifier.indexOf('@', 1)
  return at === -1 ? identifier : identifier.slice(0, at)
}

function removeLockfileEntries(
  content: string,
  removedWorkspaces: readonly string[],
  removedPackages: ReadonlySet<string>,
  remainingNames: ReadonlySet<string>,
): string {
  const output: string[] = []
  let section: 'workspaces' | 'packages' | 'trustedDependencies' | undefined
  let skipDepth = 0
  for (const line of content.split('\n')) {
    if (line.startsWith('  "workspaces": {')) section = 'workspaces'
    else if (line.startsWith('  "packages": {')) section = 'packages'
    else if (line.startsWith('  "trustedDependencies": [')) section = 'trustedDependencies'
    else if (line.startsWith('  }') || line.startsWith('  ]')) section = undefined

    if (skipDepth > 0) {
      skipDepth += (line.match(/{/g)?.length ?? 0) - (line.match(/}/g)?.length ?? 0)
      continue
    }
    if (section === 'workspaces') {
      const workspace = removedWorkspaces.find(path => line === `    "${path}": {`)
      if (workspace !== undefined) {
        skipDepth = 1
        continue
      }
    }
    if (section === 'packages') {
      const key = line.match(LOCKFILE_PACKAGE_LINE_RE)?.[1]
      if (key !== undefined && removedPackages.has(key)) continue
    }
    if (section === 'trustedDependencies') {
      const name = line.match(TRUSTED_LINE_RE)?.[1]
      if (name !== undefined && !remainingNames.has(name)) continue
    }
    output.push(line)
  }
  return output.join('\n').replace(EXTRA_BLANK_LINES_RE, '\n\n')
}

/**
 * The server image copies every workspace manifest because Bun's frozen install compares the
 * lockfile against all of them, so a removed workspace must lose its `COPY` line too.
 */
export function stripDockerManifests(
  content: string,
  removedWorkspaces: readonly string[],
): string {
  return content
    .split('\n')
    .filter(
      line => !removedWorkspaces.some(path => line === `COPY ${path}/package.json ./${path}/`),
    )
    .join('\n')
}

export function stripKnipWorkspaces(content: string, removedWorkspaces: readonly string[]): string {
  const parsed = JSON.parse(content) as {
    workspaces?: Record<string, unknown>
    ignoreWorkspaces?: string[]
  }
  for (const workspace of removedWorkspaces) delete parsed.workspaces?.[workspace]
  if (parsed.ignoreWorkspaces) {
    parsed.ignoreWorkspaces = parsed.ignoreWorkspaces.filter(
      workspace => !removedWorkspaces.includes(workspace),
    )
  }
  return `${stringifyRepositoryJson(parsed)}\n`
}

export function stripStartReferences(content: string): string {
  return content.replace(START_TABLE_ROW_RE, '').replace(START_PARAGRAPH_RE, '')
}

export function rewriteStartWorkerIdentifiers(content: string, appName: string): string {
  return content
    .replace(WORKER_NAME_FIELD_RE, `$1${appName}$2`)
    .replace(DATABASE_NAME_FIELD_RE, `$1${appName}$2`)
    .replace(BUCKET_NAME_FIELD_RE, `$1${appName}-files$2`)
}

export function startOnlyRootPackage(rootPackage: string, overlayPackage: string): string {
  const root = JSON.parse(rootPackage) as Record<string, unknown>
  const overlay = JSON.parse(overlayPackage) as {scripts: Record<string, string>}
  return `${JSON.stringify({...root, scripts: overlay.scripts}, null, 2)}\n`
}

const WORKSPACE_ENTRY_FIELDS = [
  'bin',
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
] as const

export interface WorkspaceManifest {
  name?: string
  version?: string
  bin?: Record<string, string> | string
  dependencies?: DependencyMap
  devDependencies?: DependencyMap
  optionalDependencies?: DependencyMap
  peerDependencies?: DependencyMap
}

/**
 * Bun's frozen install compares each lockfile workspace entry with that workspace's `package.json`,
 * so after the scaffold renames packages, scopes and binaries the entries are rewritten from the
 * final manifests in Bun's own layout (fields in a fixed order, dependency names sorted).
 */
export function rebuildLockfileWorkspaces(
  content: string,
  manifests: Readonly<Record<string, WorkspaceManifest | undefined>>,
): string {
  const lockfile = JSON.parse(content.replace(TRAILING_COMMA_RE, '$1')) as BunLockfile
  const removed = Object.keys(lockfile.workspaces).filter(path => manifests[path] === undefined)
  let rebuilt = pruneLockfileWorkspaces(content, removed)
  for (const path of Object.keys(lockfile.workspaces)) {
    const manifest = manifests[path]
    if (manifest === undefined) continue
    rebuilt = replaceWorkspaceEntry(rebuilt, path, serializeWorkspaceEntry(path, manifest))
  }
  return rebuilt
}

function serializeWorkspaceEntry(path: string, manifest: WorkspaceManifest): string {
  const lines = [`    ${JSON.stringify(path)}: {`]
  if (manifest.name !== undefined) lines.push(`      "name": ${JSON.stringify(manifest.name)},`)
  if (manifest.version !== undefined && path !== '') {
    lines.push(`      "version": ${JSON.stringify(manifest.version)},`)
  }
  for (const field of WORKSPACE_ENTRY_FIELDS) {
    const value = manifest[field]
    if (value === undefined) continue
    if (typeof value === 'string') {
      lines.push(`      "${field}": ${JSON.stringify(value)},`)
      continue
    }
    const names = Object.keys(value).sort((left, right) =>
      left < right ? -1 : left > right ? 1 : 0,
    )
    if (names.length === 0) continue
    lines.push(`      "${field}": {`)
    for (const name of names)
      lines.push(`        ${JSON.stringify(name)}: ${JSON.stringify(value[name])},`)
    lines.push('      },')
  }
  lines.push('    },')
  return lines.join('\n')
}

function replaceWorkspaceEntry(content: string, path: string, entry: string): string {
  const lines = content.split('\n')
  const start = lines.indexOf(`    ${JSON.stringify(path)}: {`)
  if (start === -1) return content
  let end = start
  let depth = 0
  for (; end < lines.length; end += 1) {
    const line = lines[end] as string
    depth += (line.match(/{/g)?.length ?? 0) - (line.match(/}/g)?.length ?? 0)
    if (depth === 0) break
  }
  lines.splice(start, end - start + 1, ...entry.split('\n'))
  return lines.join('\n')
}
