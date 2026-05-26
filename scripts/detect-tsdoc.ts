/**
 * TSDoc-presence scanner — closes the `hard-requirements.md` TSDoc gap
 * that Biome 2.4.14 leaves open (no `useTsdoc` rule; biome's GritQL
 * surface has no comment-trivia primitive). Flags exported declarations
 * (function, class, interface, type-alias, enum, namespace/module,
 * variable-statement) that lack a preceding `/** … *​/` block comment.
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

function hasExportModifier(node: ts.Node): boolean {
  // Modifiers live on the node's modifier list (TS 5+). The `ExportKeyword`
  // is the marker for `export function X` / `export class X` / etc. We treat
  // `export default` the same way — both surface API and both need docs.
  const modifiers = ts.canHaveModifiers(node)
    ? ts.getModifiers(node)
    : undefined
  if (!modifiers) return false
  for (const modifier of modifiers) {
    if (modifier.kind === ts.SyntaxKind.ExportKeyword) return true
  }
  return false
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
  for (const statement of sourceFile.statements) {
    if (!isDocumentable(statement)) continue
    if (!hasExportModifier(statement)) continue
    if (hasLeadingJSDoc(statement, sourceFile)) continue
    // Zod-schema-literal carve-out — only applies inside the
    // schemas/ directory family. Outside, an export named `*Schema`
    // initialised to `z.object(...)` could be anywhere and still
    // benefits from prose. Covers both the `const XSchema = z.object`
    // shape and the `type X = z.infer<typeof XSchema>` shape — both
    // are self-documenting via the underlying schema body.
    if (filePath.includes('packages/core/src/schemas/')) {
      if (isSchemaLiteralExport(statement)) continue
      if (isInferredFromSchemaType(statement)) continue
    }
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
  const result = await run()
  if (result.ok) {
    console.log('\x1b[32mNo missing TSDoc on exported symbols.\x1b[0m')
  } else {
    process.stdout.write(result.report)
    if (!result.report.endsWith('\n')) process.stdout.write('\n')
    process.exit(1)
  }
}
