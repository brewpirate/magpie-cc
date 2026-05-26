/**
 * TSDoc-presence scanner — closes the `hard-requirements.md` TSDoc gap
 * that Biome 2.4.14 leaves open (no `useTsdoc` rule; biome's GritQL
 * surface has no comment-trivia primitive). Flags **top-level
 * declarations** (function, class, interface, type-alias, enum,
 * namespace/module, variable-statement) that lack a preceding
 * `/** … *​/` block comment.
 *
 * **Scope is ALL top-level decls, not just exports.** In an agent-driven
 * codebase the next reader has no priors regardless of export status —
 * a module-internal helper like `isToolUseBlock` or a magic-named
 * constant like `const SEARCH_MINUTES = 8 * 24 * 60` needs the WHY just
 * as much as a public API. The "exported only" scope is a human-codebase
 * reflex; this codebase wants the wider check. See hard-requirements.md
 * TSDoc section.
 *
 * Why a TypeScript-compiler scanner instead of a GritQL plugin
 * (empirically verified on biome v2.4, not just doc-surveyed):
 *
 *   - `$fn <: not after  '/** $_ *​/'` — fires on documented AND
 *     undocumented functions. `after`/`before` match sibling AST
 *     nodes, NOT leading-trivia comments. Comment is attached as
 *     trivia inside the declaration's range, so the predicate
 *     doesn't see it.
 *   - `$fn <: not preceded_by '/** $_ *​/'` — silently no-op.
 *     `preceded_by` isn't a registered predicate in biome's GritQL
 *     subset; biome fails open rather than erroring.
 *   - `'/** $doc *​/ export function ...'` (positive doc-capture
 *     pattern) — silently no-op. The comment isn't part of the
 *     declaration's text in the CST that GritQL matches against.
 *   - `not $fn <: contains '/** $_ *​/'` — fires on both. `contains`
 *     checks the function body, not its surroundings.
 *
 * Conclusion: biome v2.4 GritQL cannot inspect leading comments,
 * either via positive doc-capture or via negative-predicate.
 * Trivia is unreachable. The TS compiler API exposes attached JSDoc
 * directly via `ts.getJSDocCommentsAndTags(node)`. Per the roadmap
 * (`docs/plans/grit-plugin-roadmap.md` §"Cross-cutting design notes"),
 * scripts/detect-*.ts and GritQL coexist — the scanner covers what
 * GritQL can't reach.
 *
 * Scope (first turn): `packages/core/src/**`, excluding tests and
 * `*.test.ts`. Per #282 Tier-1 plan: smallest cleanest package first;
 * widen via this scanner's `INCLUDE_GLOBS` once the package is clean.
 *
 * Allowlist (first turn):
 *
 *  - Re-exports (`export { X } from './…'`, `export * from './…'`) —
 *    the documentation lives at the source, not the re-export site.
 *    These don't carry an inner `declaration` node anyway, so the
 *    documentable-types check naturally skips them; listed here so
 *    future readers don't wonder why they aren't flagged.
 *
 *  - `.test.ts` files — test exports are scoped to the test file
 *    and never read as API surface.
 *
 *  - **Template-shape file carve-out for `packages/core/src/db/tables/**`:**
 *    each DB-table file follows a uniform 5-export template (row type,
 *    insert schema, update schema, CREATE DDL, INDEX DDL). Per-export
 *    TSDoc on this shape is forced signature-restate, which
 *    `hard-requirements.md` itself warns against ("explaining WHY/
 *    context, not restating the signature"). Instead, require ONE
 *    file-level `/** … *​/` packageDocumentation block at the top
 *    that explains the table's role; with that present, skip
 *    per-export checks within the file. Without it, fire once on
 *    line 1 of the file.
 *
 *  - **Zod-schema-literal carve-out for `packages/core/src/schemas/**`:**
 *    inside the schemas/ family, two shapes are self-documenting and
 *    skipped per-export:
 *      (1) `const XSchema = z.object(…)` / `z.discriminatedUnion(…)` /
 *          `z.enum(…)` / `z.union(…)` / `z.tuple(…)` / `z.record(…)` /
 *          `z.array(…)` — field names ARE the documentation.
 *      (2) `type X = z.infer<typeof XSchema>` — pure derivation; prose
 *          here would just say "type inferred from XSchema" which is
 *          circular signature-restate.
 *    Other exports inside schemas/ (helpers, computed constants,
 *    non-schema types) are still flagged.
 *
 *  Both carve-outs apply ONLY within their respective directories.
 *  Outside those scopes, every exported declaration is checked.
 *
 * Exit codes:
 *   0 — clean (no missing TSDoc)
 *   1 — at least one missing TSDoc (each printed file:line  name)
 */

import { Glob } from 'bun'
import * as ts from 'typescript'

const INCLUDE_GLOBS = ['packages/core/src/**/*.ts']
const EXCLUDE_SUBSTRINGS = ['node_modules', '/tests/', '.test.']

interface Hit {
  file: string
  line: number
  column: number
  kind: string
  name: string
}

function getDeclarationName(node: ts.Node): string {
  // Each documentable kind exposes its name in a slightly different shape;
  // walk them explicitly rather than reaching for any-typed `node.name`.
  if (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node)
  ) {
    return node.name?.getText() ?? '<anonymous>'
  }
  if (ts.isModuleDeclaration(node)) {
    return node.name.getText()
  }
  if (ts.isVariableStatement(node)) {
    const firstDeclarator = node.declarationList.declarations[0]
    if (firstDeclarator && ts.isIdentifier(firstDeclarator.name)) {
      return firstDeclarator.name.text
    }
    return '<destructured>'
  }
  return '<unknown>'
}

function getDeclarationKind(node: ts.Node): string {
  if (ts.isFunctionDeclaration(node)) return 'function'
  if (ts.isClassDeclaration(node)) return 'class'
  if (ts.isInterfaceDeclaration(node)) return 'interface'
  if (ts.isTypeAliasDeclaration(node)) return 'type'
  if (ts.isEnumDeclaration(node)) return 'enum'
  if (ts.isModuleDeclaration(node)) return 'namespace'
  if (ts.isVariableStatement(node)) return 'const'
  return 'declaration'
}

function isDocumentable(node: ts.Node): boolean {
  return (
    ts.isFunctionDeclaration(node) ||
    ts.isClassDeclaration(node) ||
    ts.isInterfaceDeclaration(node) ||
    ts.isTypeAliasDeclaration(node) ||
    ts.isEnumDeclaration(node) ||
    ts.isModuleDeclaration(node) ||
    ts.isVariableStatement(node)
  )
}

function hasLeadingJSDoc(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  // ts.getJSDocCommentsAndTags returns the JSDoc nodes the parser already
  // attached to this declaration. A `/** … *​/` block immediately above the
  // declaration shows up here; a regular `//` comment or `/* … *​/` (single
  // asterisk) does not. This is exactly the presence check we want — the
  // rule is specifically about `/** */`, not arbitrary comments.
  //
  // VariableStatement is a special case: parsers historically attach JSDoc
  // to the VariableDeclaration inside, not the statement. Check both.
  const directJsDoc = ts.getJSDocCommentsAndTags(node)
  if (directJsDoc.length > 0) return true

  if (ts.isVariableStatement(node)) {
    for (const declarator of node.declarationList.declarations) {
      const declaratorJsDoc = ts.getJSDocCommentsAndTags(declarator)
      if (declaratorJsDoc.length > 0) return true
    }
  }

  // Final fallback: scan raw leading-comment ranges for a `/** */` block.
  // Some Bun-specific AST quirks (e.g. file-leading directives, decorators
  // above a class) can mask the attached JSDoc. The text scan never misses.
  const fullStart = node.getFullStart()
  const sourceText = sourceFile.getFullText()
  const ranges = ts.getLeadingCommentRanges(sourceText, fullStart) ?? []
  for (const range of ranges) {
    const commentText = sourceText.slice(range.pos, range.end)
    if (commentText.startsWith('/**') && !commentText.startsWith('/***')) {
      return true
    }
  }
  return false
}

function isTemplateShapeDir(filePath: string): boolean {
  // The template-shape carve-out applies to directories where the file
  // is one of a family of files sharing a uniform export skeleton.
  // Today that's `packages/core/src/db/tables/**` — each file is one
  // DB table with row type + insert/update schemas + DDL constants.
  // The whole file's purpose is captured by a single file-level
  // packageDocumentation block; per-export TSDoc would be 5 lines of
  // signature-restate per file.
  //
  // `packages/core/src/schemas/**` uses a *different* carve-out shape
  // (per-export Zod-literal skip — see isSchemaLiteralExport) because
  // those files often mix schemas + inferred types + helper functions,
  // and only the schema-literal exports are self-documenting.
  return filePath.includes('packages/core/src/db/tables/')
}

function hasFileLevelPackageDoc(sourceFile: ts.SourceFile): boolean {
  // "File-level packageDocumentation" here means any leading `/** */`
  // block on the first non-import statement of the file. The existing
  // codebase convention (every `packages/core/src/db/tables/*.ts` file)
  // is to put one detailed `/** */` between the imports and the first
  // export, explaining the table's role — that IS the file-level doc
  // in spirit, and requiring agents to relocate it above the imports
  // would be mechanical busywork.
  //
  // If the file has no statements (or all statements are imports),
  // fall back to checking comments before the absolute file start.
  const sourceText = sourceFile.getFullText()
  let firstNonImport: ts.Statement | undefined
  for (const statement of sourceFile.statements) {
    if (
      ts.isImportDeclaration(statement) ||
      ts.isImportEqualsDeclaration(statement)
    ) {
      continue
    }
    firstNonImport = statement
    break
  }
  const probePosition = firstNonImport
    ? firstNonImport.getFullStart()
    : sourceFile.statements[0]?.getFullStart() ?? 0
  const ranges = ts.getLeadingCommentRanges(sourceText, probePosition) ?? []
  for (const range of ranges) {
    const commentText = sourceText.slice(range.pos, range.end)
    if (commentText.startsWith('/**') && !commentText.startsWith('/***')) {
      return true
    }
  }
  return false
}

function isHookFactoryExport(node: ts.Node): boolean {
  // Dashboard's `hookFor({queryKey, queryFn, staleTime, refetchInterval})`
  // factory: every `export const useFoo = hookFor({...})` is uniform
  // template shape. The TSDoc would restate the factory's own field
  // names (queryKey, queryFn, cache policy) — pure signature-restate.
  // The factory call IS the documentation; field names describe the
  // behavior. Custom-implemented hooks (arrow function body, not
  // hookFor) are still flagged because they encode non-uniform logic.
  if (!ts.isVariableStatement(node)) return false
  const declarators = node.declarationList.declarations
  if (declarators.length !== 1) return false
  const declarator = declarators[0]
  if (!declarator || !ts.isIdentifier(declarator.name)) return false
  if (!declarator.name.text.startsWith('use')) return false
  const initializer = declarator.initializer
  if (!initializer || !ts.isCallExpression(initializer)) return false
  const callee = initializer.expression
  if (!ts.isIdentifier(callee)) return false
  return callee.text === 'hookFor'
}

function isOverloadSignature(node: ts.Node): boolean {
  // TypeScript function overloads: an `export function foo(): X` with no
  // body is an overload signature; only the LAST signature (the
  // implementation, which has a `body`) carries the canonical TSDoc.
  // Flagging each overload separately would force redundant docs and is
  // a false positive — the implementation signature's doc covers the
  // whole overload set.
  if (!ts.isFunctionDeclaration(node)) return false
  return node.body === undefined
}

function isInferredFromSchemaType(node: ts.Node): boolean {
  // Type aliases of the form `type X = z.infer<typeof YSchema>` are pure
  // derivations — the schema body IS the documentation. Adding prose here
  // would be circular ("type inferred from YSchema"). Same logic as
  // isSchemaLiteralExport but for type aliases instead of consts.
  if (!ts.isTypeAliasDeclaration(node)) return false
  const aliased = node.type
  if (!ts.isTypeReferenceNode(aliased)) return false
  const referenceName = aliased.typeName
  // Match `z.infer` — property access on identifier `z`.
  if (!ts.isQualifiedName(referenceName)) return false
  if (!ts.isIdentifier(referenceName.left)) return false
  if (referenceName.left.text !== 'z') return false
  if (referenceName.right.text !== 'infer') return false
  return true
}

function isSchemaLiteralExport(node: ts.Node): boolean {
  // The Zod-schema-literal carve-out — covers exports whose name ends
  // in `Schema` and whose initializer is one of the schema-constructor
  // call shapes (`z.object`, `z.discriminatedUnion`, `z.enum`,
  // `z.union`, `z.tuple`, `z.record`, `z.array`). The body of the
  // schema IS the documentation; field names are the API surface.
  if (!ts.isVariableStatement(node)) return false
  const declarators = node.declarationList.declarations
  if (declarators.length !== 1) return false
  const declarator = declarators[0]
  if (!declarator || !ts.isIdentifier(declarator.name)) return false
  if (!declarator.name.text.endsWith('Schema')) return false
  const initializer = declarator.initializer
  if (!initializer || !ts.isCallExpression(initializer)) return false
  const callee = initializer.expression
  // Match `z.X(…)` — property access on identifier `z`.
  if (!ts.isPropertyAccessExpression(callee)) return false
  if (!ts.isIdentifier(callee.expression)) return false
  if (callee.expression.text !== 'z') return false
  const methodName = callee.name.text
  return (
    methodName === 'object' ||
    methodName === 'discriminatedUnion' ||
    methodName === 'enum' ||
    methodName === 'union' ||
    methodName === 'tuple' ||
    methodName === 'record' ||
    methodName === 'array'
  )
}

function scanFile(filePath: string, content: string): Hit[] {
  const hits: Hit[] = []
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  )

  const isInTemplateShapeDir = isTemplateShapeDir(filePath)

  // Template-shape directories: require a single file-level
  // packageDocumentation block instead of per-export TSDoc. With the
  // file-level doc present, skip the per-export walk entirely.
  if (isInTemplateShapeDir) {
    if (hasFileLevelPackageDoc(sourceFile)) return hits
    hits.push({
      file: filePath,
      line: 1,
      column: 1,
      kind: 'file',
      name: '<file-level packageDocumentation>',
    })
    return hits
  }

  // Only walk top-level statements — nested declarations (a function inside
  // a function, a class member, etc.) are out of scope for this rule. The
  // hard-requirements.md TSDoc rule applies to module-level exports.
  //
  // Overload tracking — a `function foo(): X` declaration without a body is
  // an overload signature. Only the LAST signature (the implementation,
  // which has a body) carries the canonical TSDoc; flagging each overload
  // separately would force redundant docs. Track signature streaks: an
  // overload-without-body skips the doc check entirely.
  // Scope: ALL top-level declarations, not just exported ones. In an
  // agent-driven codebase the next reader has no priors regardless of
  // export status — a module-internal helper like `isToolUseBlock` or
  // a magic-named constant like `const SEARCH_MINUTES = 8 * 24 * 60`
  // needs the WHY just as much as a public API. The "exported only"
  // scope is a human-codebase reflex; this codebase wants the wider
  // check. See hard-requirements.md TSDoc section.
  for (let index = 0; index < sourceFile.statements.length; index++) {
    const statement = sourceFile.statements[index]
    if (!statement) continue
    if (!isDocumentable(statement)) continue
    if (isOverloadSignature(statement)) continue
    if (hasLeadingJSDoc(statement, sourceFile)) continue
    // Zod-schema-literal carve-out — applies universally, not path-scoped.
    // The structural check (`const XSchema = z.object(...)` or
    // `type X = z.infer<typeof Y>`) is principled wherever it appears:
    // the schema body IS the documentation. Originally restricted to
    // `packages/core/src/schemas/**`, widened to all paths once the
    // pattern showed up in `dashboard/src/lib/schemas.ts` and
    // `server/lib/otlp.ts` with the same self-documenting property.
    if (isSchemaLiteralExport(statement)) continue
    if (isInferredFromSchemaType(statement)) continue
    // hookFor-factory carve-out — uniform template shape on the
    // dashboard's TanStack Query hook factory. The factory call's
    // own field names (queryKey, queryFn, staleTime) describe each
    // hook completely; a TSDoc would restate them.
    if (isHookFactoryExport(statement)) continue
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(
      statement.getStart(sourceFile),
    )
    hits.push({
      file: filePath,
      line: line + 1,
      column: character + 1,
      kind: getDeclarationKind(statement),
      name: getDeclarationName(statement),
    })
  }
  return hits
}

async function scan(): Promise<Hit[]> {
  const allHits: Hit[] = []
  for (const includeGlob of INCLUDE_GLOBS) {
    const glob = new Glob(includeGlob)
    for await (const filePath of glob.scan('.')) {
      let shouldSkip = false
      for (const exclude of EXCLUDE_SUBSTRINGS) {
        if (filePath.includes(exclude)) {
          shouldSkip = true
          break
        }
      }
      if (shouldSkip) continue
      const content = await Bun.file(filePath).text()
      allHits.push(...scanFile(filePath, content))
    }
  }
  return allHits
}

/**
 * One pending conversion in `--fix` mode: a contiguous run of `//` line
 * comments sitting directly above a top-level declaration that should
 * be promoted to a `/** *​/` TSDoc block.
 */
interface CommentConversion {
  filePath: string
  /** Byte offset where the `//` run starts. */
  start: number
  /** Byte offset where the `//` run ends (just after the trailing newline). */
  end: number
  /** Indentation prefix to use on the rewritten TSDoc lines. */
  indent: string
  /** Comment text lines, with `//` prefix stripped and one leading space trimmed. */
  textLines: readonly string[]
}

/**
 * Finds runs of `//` line comments directly above top-level declarations
 * that should be converted to TSDoc. Skips:
 *
 *   - Declarations that already have a `/** *​/` block (don't double-up).
 *   - Single-line `//` runs (one-liners are too often section markers
 *     like `// Schemas — MCP` to safely auto-convert; multi-line runs
 *     are nearly always genuine documentation).
 *   - Section-divider patterns within the run (e.g. `// ---- Section ----`
 *     or `// ==========`) — kept as-is even when adjacent to prose, so
 *     the run is converted only if every line is prose-shaped.
 *
 * The conversion preserves the indentation of the original `//` lines so
 * declarations nested inside namespaces or module blocks still align.
 */
function collectLineCommentConversions(
  filePath: string,
  content: string,
): CommentConversion[] {
  const conversions: CommentConversion[] = []
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true,
    ts.ScriptKind.TS,
  )
  for (const statement of sourceFile.statements) {
    if (!isDocumentable(statement)) continue
    if (isOverloadSignature(statement)) continue
    if (hasLeadingJSDoc(statement, sourceFile)) continue
    const fullStart = statement.getFullStart()
    const ranges = ts.getLeadingCommentRanges(content, fullStart) ?? []
    const lineComments = ranges.filter(
      (range) => range.kind === ts.SyntaxKind.SingleLineCommentTrivia,
    )
    if (lineComments.length < 2) continue
    // The TS API returns ranges for the whole leading trivia span. We
    // want only the trailing contiguous run — comments separated from
    // the declaration by anything other than whitespace are unrelated.
    const lastRange = lineComments[lineComments.length - 1]
    if (!lastRange) continue
    // Require the gap between the last `//` and the declaration to be
    // pure whitespace (the comment is "directly above" the decl).
    const gapText = content.slice(lastRange.end, statement.getStart())
    if (/\S/.test(gapText)) continue
    // Walk backward to find the start of the contiguous `//` run —
    // consecutive line-comment ranges with only whitespace between them.
    const runStartIndex = (() => {
      for (let index = lineComments.length - 1; index > 0; index--) {
        const current = lineComments[index]
        const previous = lineComments[index - 1]
        if (!current || !previous) return index
        const between = content.slice(previous.end, current.pos)
        // Allow only whitespace (with at most one blank line) between
        // adjacent comments — anything else breaks the run.
        if (!/^[ \t\r\n]*$/.test(between)) return index
        // Reject if there's more than one newline between (a blank line
        // separates two unrelated comment groups).
        const newlineCount = (between.match(/\n/g) ?? []).length
        if (newlineCount > 1) return index
      }
      return 0
    })()
    const runComments = lineComments.slice(runStartIndex)
    if (runComments.length < 2) continue
    const textLines = runComments.map((range) => {
      const text = content.slice(range.pos, range.end)
      // Strip leading `//` and at most one space; keep the rest verbatim
      // so any internal indentation (e.g. bullet markers) survives.
      const withoutPrefix = text.replace(/^\/\/ ?/, '')
      return withoutPrefix
    })
    // Refuse if any line looks like a section divider (`---`, `===`,
    // `***`, repeated underscores). These belong as `//` markers, not
    // TSDoc prose.
    const hasDivider = textLines.some((textLine) =>
      /^[-=*_]{3,}$/.test(textLine.trim()),
    )
    if (hasDivider) continue
    const firstRange = runComments[0]
    if (!firstRange) continue
    // Indent from the column of the first `//` in the run.
    const lineStart =
      content.lastIndexOf('\n', firstRange.pos - 1) + 1
    const indent = content.slice(lineStart, firstRange.pos)
    if (/\S/.test(indent)) continue
    // The replace span runs from the start of the first comment's line
    // (so we replace any leading whitespace) to just past the end of
    // the run, including the trailing newline if any.
    const runEnd = lastRange.end
    const trailingNewlineMatch = content.slice(runEnd).match(/^\r?\n/)
    const replaceEnd = trailingNewlineMatch
      ? runEnd + trailingNewlineMatch[0].length
      : runEnd
    conversions.push({
      filePath,
      start: lineStart,
      end: replaceEnd,
      indent,
      textLines,
    })
  }
  return conversions
}

/**
 * Renders a {@link CommentConversion} as a `/** ... *​/` TSDoc block with
 * the original indentation preserved on each line. Includes a trailing
 * newline so the rewritten file ends each block on its own line.
 */
function renderTsdocBlock(conversion: CommentConversion): string {
  const { indent, textLines } = conversion
  const lines: string[] = []
  lines.push(`${indent}/**`)
  for (const textLine of textLines) {
    if (textLine.trim().length === 0) {
      lines.push(`${indent} *`)
    } else {
      lines.push(`${indent} * ${textLine}`)
    }
  }
  lines.push(`${indent} */`)
  return `${lines.join('\n')}\n`
}

/**
 * Apply every collected conversion to the file's text. Walks the
 * conversion list in REVERSE order so earlier edits don't shift the
 * offsets of later ones — the standard text-rewrite approach when
 * working from AST-derived absolute positions.
 */
function applyConversions(
  content: string,
  conversions: readonly CommentConversion[],
): string {
  const sorted = [...conversions].sort((a, b) => b.start - a.start)
  let output = content
  for (const conversion of sorted) {
    const replacement = renderTsdocBlock(conversion)
    output =
      output.slice(0, conversion.start) +
      replacement +
      output.slice(conversion.end)
  }
  return output
}

/**
 * `--fix` mode entry point. Walks the same file set as the detector,
 * collects line-comment-above-declaration runs, rewrites each as a
 * TSDoc block, and writes the file back. Returns a per-file summary.
 */
async function runFix(): Promise<void> {
  let totalConversions = 0
  let filesChanged = 0
  for (const includeGlob of INCLUDE_GLOBS) {
    const glob = new Glob(includeGlob)
    for await (const filePath of glob.scan('.')) {
      let shouldSkip = false
      for (const exclude of EXCLUDE_SUBSTRINGS) {
        if (filePath.includes(exclude)) {
          shouldSkip = true
          break
        }
      }
      if (shouldSkip) continue
      const content = await Bun.file(filePath).text()
      const conversions = collectLineCommentConversions(filePath, content)
      if (conversions.length === 0) continue
      const output = applyConversions(content, conversions)
      await Bun.write(filePath, output)
      filesChanged += 1
      totalConversions += conversions.length
      console.log(`  ${filePath}  (${conversions.length} converted)`)
    }
  }
  if (totalConversions === 0) {
    console.log(
      '\x1b[32mNo // comment runs to convert.\x1b[0m',
    )
    return
  }
  console.log(
    `\n\x1b[32m${totalConversions} comment run(s) → TSDoc across ${filesChanged} file(s).\x1b[0m`,
  )
  console.log(
    '  Re-run `bun scripts/detect-tsdoc.ts` to verify the scanner agrees the conversions satisfy the rule.',
  )
}

/**
 * Detector entry point used by the {@link "./scan"} harness. Same
 * shape as the other detect-*.ts modules — returns `{ok, report}`
 * rather than printing + exiting. Standalone-runnable via the
 * `if (import.meta.main)` block below for individual debugging.
 */
export async function run(): Promise<{ ok: boolean; report: string }> {
  const hits = await scan()
  if (hits.length === 0) return { ok: true, report: '' }
  const lines: string[] = []
  lines.push(
    `\x1b[33m[${hits.length} ${hits.length === 1 ? 'hit' : 'hits'}]\x1b[0m Exported declaration missing /** */ block`,
  )
  for (const hit of hits) {
    lines.push(
      `  ${hit.file}:${hit.line}:${hit.column}  ${hit.kind} ${hit.name}`,
    )
  }
  lines.push('')
  lines.push(
    '  → Add a `/** … *​/` block explaining WHY/context (not signature). See hard-requirements.md TSDoc section.',
  )
  return { ok: false, report: lines.join('\n') }
}

if (import.meta.main) {
  // `--fix` mode is a one-shot rewrite tool; the default invocation
  // (no flag) is the read-only scanner the harness expects. Keeping
  // both behaviors in one file because they share the AST analysis
  // and the carve-outs — splitting would risk drift.
  if (process.argv.includes('--fix')) {
    await runFix()
  } else {
    const result = await run()
    if (result.ok) {
      console.log('\x1b[32mNo missing TSDoc on exported symbols.\x1b[0m')
    } else {
      process.stdout.write(result.report)
      if (!result.report.endsWith('\n')) process.stdout.write('\n')
      process.exit(1)
    }
  }
}
