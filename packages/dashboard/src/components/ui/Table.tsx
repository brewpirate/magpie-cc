import * as React from 'react'
import { mergeClassNames } from './utils'

/**
 * shadcn `Table` family — minimal-style data table primitives composed by
 * the dashboard's row-density panels (TopSessionsTable, Tasks list, etc.).
 * Wraps the native `<table>` in an `overflow-auto` div so wide tables
 * scroll horizontally inside their card instead of expanding the page.
 */
export const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement>
>(({ className, ...props }, ref) => (
  <div className="w-full overflow-auto">
    <table
      ref={ref}
      className={mergeClassNames('w-full caption-bottom text-xs', className)}
      {...props}
    />
  </div>
))
Table.displayName = 'Table'

/** `<thead>` slot for {@link Table} — bottom-border on its rows separates the header from the body. */
export const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead
    ref={ref}
    className={mergeClassNames(
      '[&_tr]:border-border [&_tr]:border-b',
      className,
    )}
    {...props}
  />
))
TableHeader.displayName = 'TableHeader'

/** `<tbody>` slot for {@link Table} — strips the bottom border on the last row so the table flows to the card edge. */
export const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={mergeClassNames('[&_tr:last-child]:border-0', className)}
    {...props}
  />
))
TableBody.displayName = 'TableBody'

/** `<tr>` slot for {@link Table} — bottom border + hover/selected affordances for navigable rows. */
export const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={mergeClassNames(
      'border-border/50 border-b transition-colors hover:bg-muted/30 data-[state=selected]:bg-muted',
      className,
    )}
    {...props}
  />
))
TableRow.displayName = 'TableRow'

/** `<th>` slot for {@link Table} — monospace column header with muted text. */
export const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <th
    ref={ref}
    className={mergeClassNames(
      'pb-2 text-left font-medium font-mono text-muted-foreground [&:has([role=checkbox])]:pr-0',
      className,
    )}
    {...props}
  />
))
TableHead.displayName = 'TableHead'

/** `<td>` slot for {@link Table} — minimum vertical padding to keep dense rows compact. */
export const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={mergeClassNames(
      'py-1 align-middle [&:has([role=checkbox])]:pr-0',
      className,
    )}
    {...props}
  />
))
TableCell.displayName = 'TableCell'
