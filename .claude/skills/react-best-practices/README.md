# React Best Practices

Structured React and Next.js performance optimization guidelines from Vercel Engineering, optimized for AI agents and LLMs.

## Structure

- `SKILL.md` — Skill manifest with quick reference of all 58 rules across 8 categories
- `AGENTS.md` — Full compiled document with all rules expanded (generated from rule files)
- `rules/` — Individual rule files (one per rule)
  - `_sections.md` — Section metadata (titles, impacts, descriptions)
  - `_template.md` — Template for creating new rules
  - `{area}-{description}.md` — Individual rule files (e.g., `async-parallel.md`)

## Rule File Structure

Each rule file has YAML frontmatter (`title`, `impact`, `impactDescription`, `tags`) followed by markdown content with incorrect/correct code examples.

## Area Prefixes

| Prefix | Section | Impact |
|--------|---------|--------|
| `async-` | Eliminating Waterfalls | CRITICAL |
| `bundle-` | Bundle Size Optimization | CRITICAL |
| `server-` | Server-Side Performance | HIGH |
| `client-` | Client-Side Data Fetching | MEDIUM-HIGH |
| `rerender-` | Re-render Optimization | MEDIUM |
| `rendering-` | Rendering Performance | MEDIUM |
| `js-` | JavaScript Performance | LOW-MEDIUM |
| `advanced-` | Advanced Patterns | LOW |

## Acknowledgments

Originally created by [@shuding](https://x.com/shuding) at [Vercel](https://vercel.com).
