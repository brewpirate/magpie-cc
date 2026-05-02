---
paths:
  - "ui/src/**/*.{ts,tsx}"
trigger_phrase:
  haiku: "react zustand tailwind patterns"
  opus: "zustand store split react frontend rules"
  sonnet: "react zustand tanstack conventions"
---

# React Patterns

## Stack

React 19 + TanStack Router + Zustand v5 + DaisyUI v5 + Tailwind v4 + CodeMirror 6. No MUI.

## Zustand Stores

11 stores split by update frequency in `packages/frontend/src/lib/store/`:

| Store | Purpose | Update Frequency |
|-------|---------|-----------------|
| `useIssueStore` | `selectedId`, `recentTransitions` | Medium |
| `useActivityStore` | `liveEntries`, `todoItems`, `pauseRefresh`, `termInputVisible` | High (SSE) |
| `useRunningStore` | `runningId` (Set), `activeCommand` | Low |
| `useSessionStore` | `selectedSessionId`, `selectedAutoRunId`, `showArchived`, `collapsedAutoRunIds` | Low |
| `useUIStore` | `drawerOpen`, `sidebarMode`, `profiling`, `theme`, `connectionStatus` | Low |
| `useModalStore` | `newIssueOpen`, `processOpen`, `autoConfirmOpen`, `issueDetailOpen`, `interviewTarget` | Low |
| `useConfigStore` | `projectLoaded`, `switchProjectRequested` | Low |
| `useToastStore` | toast notifications with auto-dismiss | Low |
| `useCohortStore` | `cohorts`, `selectedCohortId` | Low |
| `useFoundryStore` | `selectedExtensionId`, `detailModalOpen`, `kindFilter`, `activeTab`, `searchQuery` | Low |

### Outside React (SSE handlers, intervals)

```typescript
// CORRECT — direct state access outside components
useActivityStore.getState().addEntry(entry)
useRunningStore.getState().startCommand(issueId, command)
```

### Inside Components

```typescript
// CORRECT — selector pattern
const entries = useActivityStore(state => state.liveEntries)
const selectedId = useIssueStore(state => state.selectedId)
```

### Reset on Project Switch

```typescript
resetAllStores()  // Clears all stores + TanStack Query cache
```

## Component Organization

```
packages/frontend/src/components/
  shared/              Reusable: ProgressBar, ModalShell, ModeBadge, PanelHeader, TabBar
  activity-log/        Entry display, filters, tool cards, error navigator
  cohort-panel/        Cohort listing, detail, list items
  issue-panel/         Issue detail, metadata, steps, relationship chips
  interview-modal/     Question forms, response parsing
  config-panel/        Config fields, reducer
  pages/               Route pages (issues, activity, prompts, settings/*)
  prompts-panel/       Prompt editor with var highlighting
  session-list/        Session rows
  stats-panel/         Stage log parsing
  header/              BarfLogo, ThemePicker
  setup/               Project wizard steps, reducer, navigation
```

- `shared/` for components reused across features (ModalShell, ErrorBoundary, ConnectionBanner, TabBar, EmptyState)
- Domain subdirectories for feature-specific components
- `pages/` for route-level page components (TanStack Router)

## Custom Hooks

Located in `packages/frontend/src/lib/hooks/` (10 hooks):
- `use-queries` — TanStack Query wrappers for all server data with auto-polling
- `use-activity-entries` — processes raw entries into structured `ProcessedEntry[]`
- `use-activity-filters` — filter state for activity log
- `use-codemirror` — CodeMirror 6 editor integration with theme sync
- `use-command-runner` — command dispatch
- `use-dialog` — dialog element ref management
- `use-draft` — localStorage draft recovery
- `use-pause-aware-query` — query wrapper respecting `pauseRefresh`
- `use-save-handler` — debounced save with optimistic updates
- `use-session-resizer` — drag-to-resize panel handle

## No Arbitrary Tailwind Values

Use standard Tailwind tokens only:

```tsx
// WRONG
<span className="text-[0.65rem] py-[2px] px-[5px]">

// CORRECT
<span className="text-xs py-px px-1">
```

## react-doctor Score

Must maintain 97+/100. Run `bun run diagnose` after frontend changes.

## Modals

Use `createPortal` from `react-dom` for modals. The `ModalShell` component in `shared/` provides the standard pattern.
