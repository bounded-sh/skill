#!/usr/bin/env node

// Builds the OpenApps skill family from this repository.
//
//   node scripts/openapps/build.mjs --out <dir>
//
// OpenApps users see one product, so its skills name the CLI `openapps` and the
// platform OpenApps. This repository stays the only source: the build reads the
// tracked files of the working tree, renames the bounded-* skills to
// openapps-*, folds the `bounded` router into the `openapps` root skill, and
// rewrites CLI commands and product names in the text. Package names, config
// files, environment variables and hosts are left alone because the runtime
// still answers to them. The build refuses when a relative link breaks, when a
// skill's frontmatter name does not match its folder, or when an expected
// section of the root skills is missing, so upstream drift fails loudly here
// instead of shipping a broken twin.

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const here = path.dirname(fileURLToPath(import.meta.url))

export const OPENAPPS_SKILL_REPO = 'poofdotnew/openapps-skill'
export const OPENAPPS_CLI_PACKAGE = 'openapps'

const SOURCE_DIRS = ['bounded', 'bounded-backend', 'bounded-frontend', 'bounded-deploy', 'bounded-onchain', 'openapps', 'agents']
const SKILL_SUFFIXES = 'backend|frontend|deploy|onchain'
// Maintainer inputs of the generated plugin pages; agents read the pages.
const SKIPPED = [/^bounded-onchain\/data\//, /\/_fragments\//]
const TEXT_EXTENSIONS = new Set(['.md', '.mdc'])

// Subcommands of the CLI, plus retired ones the docs still name. A `bounded`
// followed by one of these is a command line; anywhere else the word is
// ordinary English ("bounded polling") and stays.
const CLI_COMMANDS = [
  'access', 'account', 'agent', 'analytics', 'apps', 'audit', 'billing', 'builds', 'cap', 'clone', 'collaborators',
  'completion', 'create', 'dashboard', 'data', 'decisions', 'deploy', 'dev', 'domains', 'edit', 'evidence',
  'functions', 'help', 'init', 'link', 'live', 'live-edit', 'login', 'logout', 'oapp', 'plugins', 'proposals',
  'propose', 'pull', 'runtime', 'secret', 'secrets', 'services', 'share', 'site', 'subscribe', 'tests',
  'transfer-apps', 'unshare', 'update', 'upgrade', 'verify', 'version', 'wallet', 'whoami',
]

const ROOT_DESCRIPTION = [
  'Build and ship apps on OpenApps (openapps.xyz, formerly oapps.fun): start here for a complete app,',
  "including work by an app's own agent, its keys and capabilities, and its Autonomous Public Offering (APO), then load the focused",
  'OpenApps skill for backend, frontend, deployment, or onchain work.',
]

// Passages whose meaning differs between the two names, rewritten for openapps
// before the generic rules below: under openapps, `create` makes an app with its
// own agent, where under bounded it is the prompt-build lane. Each is an exact
// passage of its source file that must occur there once, so an upstream edit to
// one fails the build instead of shipping the Bounded meaning under the OpenApps
// name.
const OPENAPPS_PASSAGES = {
  'bounded-deploy/docs/cli-reference.md': [
    [
      "## Prompt-driven builds - `create`, `edit`, `builds`\n\nBounded's own build agent writes the app from a prompt. The same control plane\nthe hosted create page and the in-app widget drive: a prompt creates the app and\nits first build, and later prompts iterate on it. A run started from the CLI is\nthe same object the widget shows, and vice versa.",
      [
        '## An app with its own agent - `create`, `bring`, `page`',
        '',
        '`create` makes an app from an idea together with its own agent, which builds the first version and keeps working on it.',
        '`bring` gives an app you already have its own agent; deploy it with its source first.',
        'An app made by `deploy --create` or by a first `site deploy` needs no `bring`: that command gives it its agent, resting until its creator starts it on the page, and prints the page.',
        'Both print the app\'s agent page, where its creator follows the agent and talks to it, and neither links this folder: later commands about the app take `--app-id <appId>`.',
        '',
        '| Command | Does | Key flags |',
        '|---|---|---|',
        '| `create <idea>` | Create an app with its own agent, which builds it, and print its agent page | `--name`, `--tagline`, `--icon`, `--focus`, `--public-page` |',
        '| `bring` | Give the app in this folder (or `--app-id`) its own agent and print its agent page; with `--github <owner>/<name>` it makes nothing and prints a link where the creator brings in that repository | `--app-id`, `--about`, `--name`, `--tagline`, `--icon`, `--focus`, `--public-page`, `--github` |',
        '| `page [public\\|private]` | Print the app\'s agent page, a private one included, or first choose who can see it | `--app-id` |',
        '',
        '```bash',
        'npx openapps create "a notes app with tags and search"   # the app and its own agent, which builds it',
        'npx openapps bring                                       # give the app in this folder its own agent',
        'npx openapps page --app-id <appId>                       # print its agent page',
        'npx openapps page public --app-id <appId>                # let anyone find it',
        '```',
        '',
        'A new app\'s page is private unless `--public-page`; who can open the app\'s own site is a separate setting.',
        '`bring` first checks that the app can be brought: an app that is not ready gets nothing made, and the refusal names the fix.',
        'Run the same `create` or `bring` again after an error and it picks up the same app instead of creating a second one.',
        '`--json` emits one document with `ok`, `action`, `appId`, `rootAppId`, `name`, `slug`, `pageUrl`, `isPrivate` and `status`, plus `next` (each step\'s `command` and `why`) for `create` and `bring`, and `alreadyHadAgent: true` when the run made nothing new.',
        '`bring --github` emits `ok`, `action`, `github`, `launchUrl` and `created: false` instead.',
        'A refusal carries `code`, `error`, and a `fix` command or `url` where there is one.',
        '`--quiet` prints the page URL.',
        '[Once the app has its own agent](../../openapps/SKILL.md#once-the-app-has-its-own-agent) says how your coding agent keeps contributing.',
        '',
        '## Prompt-driven builds - `edit`, `builds`',
        '',
        'The platform\'s build agent can also change an app you deployed yourself from a prompt: `edit` submits the prompt against the linked app and watches its build.',
      ].join('\n'),
    ],
    [
      "| `create <prompt>` | Create an app from a prompt, submit its first build, watch it to completion, and link the app so the next command resolves it | `--name`, `--no-watch`, `--timeout` (default 30m; `0` waits indefinitely) |\n",
      '',
    ],
    ['bounded create "a notes app with tags and search"   # create + first build + watch\n', ''],
    [
      '\n`create` records the new app the same way `deploy --create` does, so `edit` and\n`builds` resolve it from the project with no `--app-id`.\n\n**A created app is private.** Genesis mints every app behind the Bounded site\ngate, so its url shows visitors the private-site page until you publish it:\n\n```bash\nbounded site privacy public --app-id <id>\n```\n',
      '\n',
    ],
    [', plus `slug`/`url` for `create`); a run', '); a run'],
    ['the app id for `create`\nand `edit`, one run id', 'the app id for `edit`,\none run id'],
    [
      '\nCreation is journaled by idempotency key, so a create that reports the prior\nattempt as still converging is waited out on the same key rather than creating a\nsecond app.\n',
      '\n',
    ],
  ],
  'bounded-deploy/docs/quickstart.md': [
    [
      "To have Bounded's build agent write the app from a prompt instead, and to\niterate on it with more prompts, see [Prompt-driven builds](cli-reference.md#prompt-driven-builds---create-edit-builds).",
      "For a new app from an idea, `npx openapps create \"<idea>\"` makes the app and its own agent, which writes it; see\n[An app with its own agent](cli-reference.md#an-app-with-its-own-agent---create-bring-page).\nWhen you write the app yourself, this path ends by [giving it its own agent](#give-the-app-its-own-agent).",
    ],
    [
      '## Publish an Owned OpenApps frontend from local source\n',
      [
        '## Give the app its own agent',
        '',
        'A new app is finished when it has its own agent and the person you work for has the link to its agent page.',
        'Once its policy and site are deployed with source, run this in the project folder:',
        '',
        '```bash',
        'npx openapps bring',
        '```',
        '',
        'It prints the agent page link: give it to the person without asking first.',
        'The page is private to them unless `--public-page` is passed, and when the app is not ready yet `bring` makes nothing and names the fix.',
        '',
        '## Publish an Owned OpenApps frontend from local source',
        '',
      ].join('\n'),
    ],
  ],
  'bounded-deploy/SKILL.md': [
    [
      'For a new project or a normal release, read\n[docs/quickstart.md](docs/quickstart.md). The expected path is:\n\n```bash\nbounded init\nbounded deploy --create --name my-app\n```\n',
      [
        'For a new app from an idea, `npx openapps create "<idea>"` makes the app and its own agent, which builds it; use it unless the person asked you to build the app yourself ([finish with the agent page](../openapps/SKILL.md#finish-with-the-agent-page)).',
        'For an app you build yourself, or a normal release, read [docs/quickstart.md](docs/quickstart.md).',
        'A new app\'s path ends with its own agent:',
        '',
        '```bash',
        'npx openapps init',
        'npx openapps deploy --create --name my-app',
        'npx openapps site deploy ./dist   # its built site, in a folder of its own',
        'npx openapps bring                # its own agent; prints the agent page link',
        '```',
        '',
        'Give the person the agent page link `bring` prints; the work is not done before that.',
        '',
      ].join('\n'),
    ],
    [
      '| Build an app from a prompt, iterate with `edit`, watch/cancel/gate a run | [docs/cli-reference.md](docs/cli-reference.md) (Prompt-driven builds) |',
      '| Create an app with its own agent, bring an app you have to one, print its agent page or choose who sees it | [docs/cli-reference.md](docs/cli-reference.md) (An app with its own agent) |\n| Change a deployed app from a prompt with `edit`, watch/cancel/gate a run | [docs/cli-reference.md](docs/cli-reference.md) (Prompt-driven builds) |',
    ],
  ],
  'bounded/SKILL.md': [
    [
      'For a complete app, work through backend, frontend, then deploy. Add onchain\nonly when requested.\n\n```text\ndesign policy + functions -> build client -> deploy -> test happy path and a denied boundary\n```\n',
      [
        'For a complete app you write yourself, work through backend, frontend, then deploy, and finish with its [agent page](#finish-with-the-agent-page).',
        'Add onchain only when requested.',
        '',
        '```text',
        'design policy + functions -> build client -> deploy with source -> test happy path and a denied boundary -> npx openapps bring -> give the person the agent page link',
        '```',
        '',
      ].join('\n'),
    ],
  ],
  'agents/AGENTS.md': [
    [
      '- `bounded create "<prompt>"` hands the whole app to Bounded\'s build agent and\n  `bounded edit "<prompt>"` iterates on it, with `bounded builds` to watch,\n  cancel, or decide a gate. That is a different path from the flow above: use it\n  when the user wants the platform to write the app, not when you are writing it.',
      '- For a new app from an idea, `npx openapps create "<idea>"` makes the app with\n  its own agent, which writes it, and prints the app\'s agent page; give the user\n  that link. Follow the flow above only when the user asked you to write the app,\n  then finish with `npx openapps bring`, which gives it its own agent and prints\n  the same link.',
    ],
  ],
  'agents/windsurfrules.md': [
    [
      '`bounded create "<prompt>"` hands the whole app to Bounded\'s build agent and\n`bounded edit "<prompt>"` iterates on it; `bounded builds list|watch|cancel|gate`\nsteers the run. Use that path when the user wants the platform to write the app,\nnot when you are writing it.',
      'For a new app from an idea, `npx openapps create "<idea>"` makes the app with its\nown agent, which writes it, and prints the app\'s agent page; give the user that\nlink. Write the app yourself only when the user asked you to, then finish with\n`npx openapps bring`, which gives it its own agent and prints the same link.',
    ],
  ],
}

function die(message) {
  console.error(`openapps build: ${message}`)
  process.exit(1)
}

function parseArgs(argv) {
  const args = { out: null }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out') args.out = argv[++i]
    else die(`unknown argument ${argv[i]}`)
  }
  if (!args.out) die('usage: build.mjs --out <dir>')
  return args
}

function git(...args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
}

function filesBelow(directory) {
  const files = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name)
    if (entry.isDirectory()) files.push(...filesBelow(absolute))
    else files.push(absolute)
  }
  return files
}

// targetPath maps a source path to its place in the OpenApps family.
function targetPath(source) {
  const [top, ...rest] = source.split('/')
  let dir = top
  if (top === 'bounded') dir = 'openapps'
  else if (top.startsWith('bounded-')) dir = `openapps-${top.slice('bounded-'.length)}`
  const file = rest.join('/').replace(/(^|\/|-)bounded(?=[.-])/g, '$1openapps')
  return `${dir}/${file}`
}

const commandAlternation = CLI_COMMANDS.map((command) => command.replace('-', '\\-')).join('|')

// withOpenAppsPassages applies OPENAPPS_PASSAGES to one source file's text.
export function withOpenAppsPassages(source, text) {
  for (const [from, to] of OPENAPPS_PASSAGES[source] ?? []) {
    const at = text.indexOf(from)
    if (at < 0 || text.indexOf(from, at + 1) >= 0) {
      die(`${source} no longer holds exactly one passage that scripts/openapps/build.mjs rewrites for openapps: ${JSON.stringify(from.slice(0, 60))}`)
    }
    text = text.slice(0, at) + to + text.slice(at + from.length)
  }
  return text
}

// rewrite turns Bounded wording into OpenApps wording. Each rule is narrow on
// purpose: identifiers the runtime still reads (@bounded-sh/client, BOUNDED_*,
// ~/.bounded, ctx.bounded, bounded_ seeds, *.bounded.sh hosts) never match, and
// neither does the English adjective. bounded.json becomes openapps.json, the
// name the openapps CLI reads first, except where a line names an older project's file.
export function rewrite(text) {
  return text
    .replace(/^<!-- GENERATED FILE\.[\s\S]*?-->\n\n?/, '')
    .replace(/Without Node, the shell installer\s+`curl -fsSL https:\/\/get\.bounded\.sh\/install\.sh \| sh` installs a global `bounded`\s+on macOS and Linux\./g,
      'For a global command, `npm install -g openapps` installs `openapps`.')
    .replace(/^# If this old shell-installed build has no `update` command, run the installer once:\ncurl -fsSL https:\/\/get\.bounded\.sh\/install\.sh \| sh\n/gm, '')
    .replace(/ If an older shell-installed\s+CLI does not recognize `update`, run\s+`curl -fsSL https:\/\/get\.bounded\.sh\/install\.sh \| sh` once\./g, '')
    .replace(/; this skill family writes commands in the\s+bare `bounded <command>` form, which is what a global install answers to\./g,
      ', as this skill family\nwrites them; npx runs the installed CLI, or fetches it from npm when it is missing.')
    .replace(/(^|[^\w.@/-])(?<!older project's `)bounded\.json\b/gm, '$1openapps.json')
    .replace(/The CLI also reads `openapps\.json`, the same file under its OpenApps name, which wins when a directory holds both\./g,
      "An older project's `bounded.json` still works; `openapps.json` wins when a directory holds both.")
    .replace(/\bbounded-sh\/skill\b/g, OPENAPPS_SKILL_REPO)
    .replace(/@bounded-sh\/cli(?![\w-])/g, OPENAPPS_CLI_PACKAGE)
    .replace(new RegExp(`\\bbounded-(${SKILL_SUFFIXES})\\b`, 'g'), 'openapps-$1')
    .replace(/(^|[\s(`'"/])bounded\/(?=[\w.-])/gm, '$1openapps/')
    .replace(/\bnpx bounded\b/g, 'npx openapps')
    // Commands run through npx so they work without an install; headings keep the bare name and their anchors.
    .replace(new RegExp(`(?<!^#.*)(^|[^\\w.@/-])bounded(?= (?:${commandAlternation})\\b| --?[a-z]| <)`, 'gm'), '$1npx openapps')
    .replace(new RegExp(`(^|[^\\w.@/-])bounded(?= (?:${commandAlternation})\\b| --?[a-z]| <)`, 'gm'), '$1openapps')
    .replace(new RegExp(`(\\]\\([^)#\\s]*#[\\w-]*?)bounded-(?=(?:${commandAlternation})\\b)`, 'g'), '$1openapps-')
    .replace(/(['"])bounded\1(?=, \[)/g, '$1openapps$1')
    .replace(/\brules\/bounded\.mdc\b/g, 'rules/openapps.mdc')
    .replace(/\bThe bounded app\b/g, 'The OpenApps app')
    .replace(/`bounded`/g, '`openapps`')
    .replace(/\*\*bounded\*\*/g, '**openapps**')
    .replace(/\bthe bounded skill\b/g, 'the openapps skill')
    .replace(/\bBounded \(bounded\.sh\)/g, 'OpenApps (openapps.xyz)')
    .replace(/(^|[^\w.@/-])Bounded\b(?!\.sh)/gm, '$1OpenApps')
    .replace(/\[OpenApps\]\(https:\/\/bounded\.sh\/?\)/g, '[OpenApps](https://openapps.xyz)')
    .replace(/\b([Aa]) OpenApps\b/g, '$1n OpenApps')
    .replace(/\bOpenApps's\b/g, "OpenApps'")
}

function splitFrontmatter(source, file) {
  const match = source.match(/^---\n([\s\S]*?)\n---\n/)
  if (!match) die(`${file} has no frontmatter`)
  return { frontmatter: match[1], body: source.slice(match[0].length) }
}

// sections splits a markdown body into its preamble and `## ` sections, keyed
// by heading text.
function sections(body, file) {
  const parts = body.split(/^(?=## )/m)
  const preamble = parts.shift()
  const byHeading = new Map()
  for (const part of parts) byHeading.set(part.match(/^## (.+)$/m)[1].trim(), part)
  return {
    preamble,
    take(heading) {
      const part = byHeading.get(heading)
      if (part === undefined) die(`${file} no longer has a "## ${heading}" section; update scripts/openapps/build.mjs`)
      return part
    },
  }
}

function withoutLines(part, patterns, file) {
  const lines = part.split('\n')
  const kept = lines.filter((line) => !patterns.some((pattern) => pattern.test(line)))
  if (lines.length - kept.length !== patterns.length) die(`${file}: expected to drop ${patterns.length} lines, dropped ${lines.length - kept.length}`)
  return kept.join('\n')
}

// mergeRoot folds the Bounded router into the OpenApps skill, so an OpenApps
// user has one entry point that both starts an app and explains what an oApp is.
function mergeRoot(routerSource, openappsSource) {
  const router = sections(splitFrontmatter(routerSource, 'bounded/SKILL.md').body, 'bounded/SKILL.md')
  const openapps = sections(splitFrontmatter(openappsSource, 'openapps/SKILL.md').body, 'openapps/SKILL.md')
  const workByPhase = withoutLines(router.take('Work by phase'), [/\*\*openapps\*\*/], 'bounded/SKILL.md')
  const coreRules = withoutLines(router.take('Core rules'), [/^Do not use `--all`/, /^The retired `oapps-fun`/], 'bounded/SKILL.md')
  const frontmatter = ['---', 'name: openapps', 'description: >-', ...ROOT_DESCRIPTION.map((line) => `  ${line}`), '---', ''].join('\n')
  return frontmatter + [
    openapps.preamble,
    openapps.take('Finish with the agent page'),
    openapps.take('Choose the workflow'),
    openapps.take('Once the app has its own agent'),
    openapps.take('Capability constraints'),
    router.take('Start'),
    workByPhase,
    router.take('Cross-cutting references'),
    coreRules,
    openapps.take('References'),
  ].map((part) => part.replace(/\n*$/, '\n')).join('\n')
}

// githubSlug and headingAnchors match scripts/validate.mjs, so an anchor the
// rewrite renamed is caught the same way a hand-written broken anchor is.
function githubSlug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[`*~]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

function headingAnchors(file) {
  const anchors = new Set()
  const counts = new Map()
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)?.[1]
    if (!heading) continue
    const base = githubSlug(heading)
    const count = counts.get(base) ?? 0
    counts.set(base, count + 1)
    anchors.add(count === 0 ? base : `${base}-${count}`)
  }
  return anchors
}

function checkOutput(out) {
  const problems = []
  for (const file of filesBelow(out)) {
    const relative = path.relative(out, file)
    if (relative.endsWith('/SKILL.md')) {
      const name = readFileSync(file, 'utf8').match(/^name:\s*(\S+)$/m)?.[1]
      if (name !== path.dirname(relative)) problems.push(`${relative}: frontmatter name ${name} does not match its folder`)
    }
    if (!TEXT_EXTENSIONS.has(path.extname(file))) continue
    const source = readFileSync(file, 'utf8')
    for (const match of source.matchAll(/\]\(([^)\s]+)\)/g)) {
      const [target, anchor] = match[1].split('#')
      if (/^[a-z]+:/i.test(target)) continue
      const linked = target ? path.resolve(path.dirname(file), target) : file
      if (!existsSync(linked)) problems.push(`${relative}: broken link ${match[1]}`)
      else if (anchor && linked.endsWith('.md') && !headingAnchors(linked).has(decodeURIComponent(anchor).toLowerCase())) problems.push(`${relative}: broken anchor ${match[1]}`)
    }
  }
  if (problems.length) die(`the generated family is broken:\n  ${problems.join('\n  ')}`)
}

// residue counts what still says bounded, so a reviewer sees what the rewrite
// deliberately kept.
function residue(out) {
  const counts = new Map()
  for (const file of filesBelow(out)) {
    if (!TEXT_EXTENSIONS.has(path.extname(file))) continue
    for (const match of readFileSync(file, 'utf8').matchAll(/[\w@.~/-]*bounded[\w.-]*/gi)) {
      const token = match[0].replace(/^.*?(@bounded-sh\/[\w-]+|[\w-]*\.?bounded\.(?:sh|app|json)|BOUNDED_\w*|ctx\.bounded|\.bounded\/?|bounded_\w*).*$/i, '$1')
      counts.set(token, (counts.get(token) || 0) + 1)
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])
}

export function build({ out }) {
  const sources = git('ls-files', '-z', '--', ...SOURCE_DIRS).split('\0').filter(Boolean)
  if (!sources.includes('bounded/SKILL.md') || !sources.includes('openapps/SKILL.md')) die('the bounded and openapps root skills are missing')
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const written = new Set()
  const rewritten = new Set()
  for (const source of sources) {
    if (source === 'bounded/SKILL.md' || source === 'openapps/SKILL.md') continue
    if (SKIPPED.some((pattern) => pattern.test(source))) continue
    const target = targetPath(source)
    if (written.has(target)) die(`${source} collides with another file at ${target}`)
    written.add(target)
    const file = path.join(root, source)
    const destination = path.join(out, target)
    mkdirSync(path.dirname(destination), { recursive: true })
    const bytes = readFileSync(file)
    const text = TEXT_EXTENSIONS.has(path.extname(file))
    if (text && OPENAPPS_PASSAGES[source]) rewritten.add(source)
    writeFileSync(destination, text ? rewrite(withOpenAppsPassages(source, bytes.toString('utf8'))) : bytes, { mode: statSync(file).mode })
  }
  const router = withOpenAppsPassages('bounded/SKILL.md', readFileSync(path.join(root, 'bounded/SKILL.md'), 'utf8'))
  if (OPENAPPS_PASSAGES['bounded/SKILL.md']) rewritten.add('bounded/SKILL.md')
  const unused = Object.keys(OPENAPPS_PASSAGES).filter((source) => !rewritten.has(source))
  if (unused.length) die(`scripts/openapps/build.mjs rewrites passages of ${unused.join(', ')}, which the OpenApps family no longer builds`)
  const merged = mergeRoot(router, readFileSync(path.join(root, 'openapps/SKILL.md'), 'utf8'))
  writeFileSync(path.join(out, 'openapps/SKILL.md'), rewrite(merged))
  writeFileSync(path.join(out, 'README.md'), readFileSync(path.join(here, 'README.md.tmpl'), 'utf8'))
  checkOutput(out)
  return { residue: residue(out) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  const { residue: kept } = build({ out: path.resolve(args.out) })
  console.log(`built the OpenApps skill family into ${args.out}`)
  console.log('kept on purpose (identifiers the runtime still reads, and plain English):')
  for (const [token, count] of kept) console.log(`  ${String(count).padStart(5)}  ${token}`)
}
