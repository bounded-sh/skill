#!/usr/bin/env node

// Deterministic nested Table of Contents generator & drift checker for large docs.
//
//   node scripts/sync-toc.mjs          # write / update TOC blocks in place
//   node scripts/sync-toc.mjs --check  # fail non-zero if any TOC is missing or stale
//
// Targets every hand-authored markdown doc under
//   {bounded,bounded-backend,bounded-frontend,bounded-deploy,bounded-onchain,openapps}/docs/**/*.md
//   bounded/guides/*.md
// with >= 150 lines (excluding any existing TOC block), skipping generated/example
// surfaces (docs/plugins/*, docs/examples/*, docs/plugin-signatures.md, _fragments/).

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const MIN_LINES = 150
export const TOC_START = '<!-- toc:start -->'
export const TOC_END = '<!-- toc:end -->'

const TARGET_ROOTS = [
  'bounded/docs',
  'bounded/guides',
  'bounded-backend/docs',
  'bounded-frontend/docs',
  'bounded-deploy/docs',
  'bounded-onchain/docs',
  'openapps/docs',
]

const SKIP_DIRS = new Set(['plugins', 'examples', '_fragments'])
const SKIP_FILES = new Set(['plugin-signatures.md'])

export function githubSlug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/<[^>]*>/g, '')
    .replace(/[`*~]/g, '')
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

function parseFenceOpen(line) {
  const m = line.match(/^ {0,3}(`{3,}|~{3,})/)
  if (!m) return null
  return { char: m[1][0], length: m[1].length }
}

function isFenceClose(line, fence) {
  const m = line.match(/^ {0,3}(`{3,}|~{3,})\s*$/)
  return Boolean(m && m[1][0] === fence.char && m[1].length >= fence.length)
}

export function headingAnchorsFromText(source) {
  const anchors = new Set()
  const counts = new Map()
  let fence = null
  for (const line of source.split('\n')) {
    if (fence) {
      if (isFenceClose(line, fence)) fence = null
      continue
    }
    const opened = parseFenceOpen(line)
    if (opened) {
      fence = opened
      continue
    }
    const heading = line.match(/^#{1,6}\s+(.+?)\s*#*\s*$/)?.[1]
    if (!heading) continue
    const base = githubSlug(heading)
    const count = counts.get(base) ?? 0
    counts.set(base, count + 1)
    anchors.add(count === 0 ? base : `${base}-${count}`)
  }
  return anchors
}

function formatLabel(rawHeading) {
  return rawHeading
    .replace(/\s+#+\s*$/, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\u2014/g, '-')
    .replace(/\|/g, '\\|')
    .replace(/\[/g, '(')
    .replace(/\]/g, ')')
    .trim()
}

function stripExistingToc(source) {
  const lines = source.split('\n')
  const startIdx = lines.findIndex((line) => line.trim() === TOC_START)
  if (startIdx === -1) return { stripped: source, hadToc: false }
  const endIdx = lines.findIndex((line, i) => i > startIdx && line.trim() === TOC_END)
  if (endIdx === -1) return { stripped: source, hadToc: false }

  let beforeEnd = startIdx
  while (beforeEnd > 0 && lines[beforeEnd - 1].trim() === '') beforeEnd--
  let afterStart = endIdx + 1
  while (afterStart < lines.length && lines[afterStart].trim() === '') afterStart++

  const before = lines.slice(0, beforeEnd)
  const after = lines.slice(afterStart)
  const merged = before.length > 0 && after.length > 0
    ? [...before, '', ...after]
    : [...before, ...after]
  return { stripped: merged.join('\n'), hadToc: true }
}

function scanHeadings(lines) {
  const headings = []
  let fence = null
  let inToc = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (line.trim() === TOC_START) {
      inToc = true
      continue
    }
    if (inToc) {
      if (line.trim() === TOC_END) inToc = false
      continue
    }
    if (fence) {
      if (isFenceClose(line, fence)) fence = null
      continue
    }
    const opened = parseFenceOpen(line)
    if (opened) {
      fence = opened
      continue
    }
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (!match) continue
    headings.push({
      level: match[1].length,
      rawText: match[2],
      lineIndex: i,
    })
  }
  return headings
}

function computeAnchorsForDocument(lines) {
  const byLine = new Map()
  const counts = new Map()
  let fence = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (fence) {
      if (isFenceClose(line, fence)) fence = null
      continue
    }
    const opened = parseFenceOpen(line)
    if (opened) {
      fence = opened
      continue
    }
    const match = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (!match) continue
    const base = githubSlug(match[2])
    const count = counts.get(base) ?? 0
    counts.set(base, count + 1)
    byLine.set(i, count === 0 ? base : `${base}-${count}`)
  }
  return byLine
}

function buildSections(lines, topLevel, subLevel) {
  const headings = scanHeadings(lines)
  const anchorsByLine = computeAnchorsForDocument(lines)
  const sections = []
  let current = null
  for (const h of headings) {
    if (h.level === topLevel) {
      current = {
        label: formatLabel(h.rawText),
        anchor: anchorsByLine.get(h.lineIndex) ?? githubSlug(h.rawText),
        startLine: h.lineIndex + 1,
        endLine: h.lineIndex + 1,
        subsections: [],
      }
      sections.push(current)
    } else if (h.level === subLevel && current) {
      current.subsections.push(formatLabel(h.rawText))
    }
  }
  for (let i = 0; i < sections.length; i++) {
    const nextStartIdx = i + 1 < sections.length ? sections[i + 1].startLine - 2 : lines.length - 1
    let lastNonBlank = nextStartIdx
    while (lastNonBlank >= sections[i].startLine - 1 && lines[lastNonBlank].trim() === '') {
      lastNonBlank--
    }
    sections[i].endLine = Math.max(sections[i].startLine, lastNonBlank + 1)
  }
  return sections
}

function renderTocBlock(sections) {
  const rows = sections.map((sec) => {
    const subs = sec.subsections.length > 0 ? sec.subsections.join(', ') : '-'
    return `| [${sec.label}](#${sec.anchor}) | ${subs} | L${sec.startLine}-L${sec.endLine} |`
  })
  return [
    TOC_START,
    '## Contents',
    '',
    'Read only the line range you need.',
    '',
    '| Section | Subsections | Lines |',
    '|---|---|---|',
    ...rows,
    TOC_END,
  ].join('\n')
}

function findInsertIndex(strippedLines, firstSectionLineIndex) {
  if (firstSectionLineIndex <= 20) return firstSectionLineIndex
  const titleIdx = strippedLines.findIndex((line) => /^#\s+/.test(line))
  let i = titleIdx >= 0 ? titleIdx + 1 : 0
  while (i < firstSectionLineIndex && strippedLines[i].trim() === '') i++
  while (
    i < firstSectionLineIndex
    && strippedLines[i].trim() !== ''
    && !parseFenceOpen(strippedLines[i])
    && !/^#{1,6}\s+/.test(strippedLines[i])
  ) {
    i++
  }
  return i > 0 ? i : firstSectionLineIndex
}

function assembleWithToc(strippedLines, insertAt, tocBlock) {
  let beforeEnd = insertAt
  while (beforeEnd > 0 && strippedLines[beforeEnd - 1].trim() === '') beforeEnd--
  let afterStart = insertAt
  while (afterStart < strippedLines.length && strippedLines[afterStart].trim() === '') afterStart++
  const before = strippedLines.slice(0, beforeEnd)
  const after = strippedLines.slice(afterStart)
  const tocLines = tocBlock.split('\n')

  const parts = []
  if (before.length > 0) parts.push(...before, '')
  parts.push(...tocLines, '', ...after)
  return parts.join('\n')
}

export function syncTocText(source, { force = false } = {}) {
  const trailingNewline = source.endsWith('\n')
  const normalized = trailingNewline ? source.slice(0, -1) : source
  const { stripped, hadToc } = stripExistingToc(normalized)
  const strippedLines = stripped.split('\n')

  if (!force && strippedLines.length < MIN_LINES) {
    if (!hadToc) return source
    return trailingNewline ? `${stripped}\n` : stripped
  }

  const headings = scanHeadings(strippedLines)
  const hasH2 = headings.some((h) => h.level === 2)
  const hasH3 = headings.some((h) => h.level === 3)
  if (!hasH2 && !hasH3) return source

  const topLevel = hasH2 ? 2 : 3
  const subLevel = topLevel + 1
  const firstSection = headings.find((h) => h.level === topLevel)
  if (!firstSection) return source

  const insertAt = findInsertIndex(strippedLines, firstSection.lineIndex)

  // Pass 1: insert placeholder TOC so total line count matches the final file.
  const pass1Sections = buildSections(strippedLines, topLevel, subLevel)
  const pass1Text = assembleWithToc(strippedLines, insertAt, renderTocBlock(pass1Sections))

  // Pass 2: recompute exact 1-based line ranges and deduplicated anchors on the
  // post-insertion document so every L<start>-L<end> and #anchor is 100% exact.
  const pass1Lines = pass1Text.split('\n')
  const pass2Sections = buildSections(pass1Lines, topLevel, subLevel)
  const pass2Text = assembleWithToc(strippedLines, insertAt, renderTocBlock(pass2Sections))

  if (pass2Text.split('\n').length !== pass1Lines.length) {
    throw new Error('sync-toc internal error: pass 2 changed line count')
  }

  return trailingNewline ? `${pass2Text}\n` : pass2Text
}

export function collectTargetFiles(baseDir = root) {
  const files = []
  function walk(dir) {
    if (!existsSync(dir)) return
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        walk(abs)
      } else if (entry.name.endsWith('.md') && !SKIP_FILES.has(entry.name)) {
        files.push(abs)
      }
    }
  }
  for (const rel of TARGET_ROOTS) walk(path.join(baseDir, rel))
  return files.sort()
}

export function syncAll({ check = false, baseDir = root } = {}) {
  const files = collectTargetFiles(baseDir)
  const updated = []
  const drifted = []
  let withTocCount = 0

  for (const file of files) {
    const before = readFileSync(file, 'utf8')
    const after = syncTocText(before)
    if (after.includes(TOC_START)) withTocCount++
    if (after !== before) {
      const rel = path.relative(baseDir, file).replaceAll(path.sep, '/')
      if (check) drifted.push(rel)
      else {
        writeFileSync(file, after, 'utf8')
        updated.push(rel)
      }
    }
  }
  return { totalScanned: files.length, withTocCount, updated, drifted }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = new Set(process.argv.slice(2))
  const check = args.has('--check')
  for (const arg of args) {
    if (arg !== '--check') {
      console.error(`sync-toc: unknown argument ${arg}`)
      process.exit(1)
    }
  }

  const result = syncAll({ check })
  if (check) {
    if (result.drifted.length > 0) {
      console.error(`TOC drift detected in ${result.drifted.length} file(s). Run \`node scripts/sync-toc.mjs\`:`)
      for (const rel of result.drifted) console.error(`- ${rel}`)
      process.exit(1)
    }
    console.log(`TOC check passed: ${result.withTocCount} large docs (${result.totalScanned} scanned) have exact line-numbered TOCs.`)
  } else {
    console.log(`TOC sync complete: updated ${result.updated.length} file(s), ${result.withTocCount} large docs indexed (${result.totalScanned} scanned).`)
  }
}
