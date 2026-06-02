import type React from 'react'
import ReactMarkdown from 'react-markdown'
import type { Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'

/**
 * The dashboard's shared react-markdown element overrides. Every markdown node
 * (paragraphs, headings, lists, links, code, tables, …) is mapped to the app's
 * design tokens — `text-foreground`, `muted-foreground`, `border`,
 * `status-cyan`, etc. — so rendered markdown matches the surrounding UI instead
 * of falling back to the browser's default user-agent styling.
 *
 * Centralised here because {@link MarkdownContent} is the single renderer for
 * it. Before #380 this map was duplicated byte-for-byte in ProjectMemoryCard
 * and ConversationPane; a token change had to be applied in both copies or they
 * drifted apart (the `td` text color had in fact already drifted). Keeping one
 * copy means a design-token change lands in exactly one place.
 */
const markdownComponents: Components = {
  p: ({ children }: { children?: React.ReactNode }) => (
    <p className="my-1.5">{children}</p>
  ),
  h1: ({ children }: { children?: React.ReactNode }) => (
    <h1 className="mt-3 mb-1.5 font-semibold text-base text-foreground">
      {children}
    </h1>
  ),
  h2: ({ children }: { children?: React.ReactNode }) => (
    <h2 className="mt-3 mb-1.5 font-semibold text-foreground text-sm">
      {children}
    </h2>
  ),
  h3: ({ children }: { children?: React.ReactNode }) => (
    <h3 className="mt-2 mb-1 font-semibold text-muted-foreground text-sm">
      {children}
    </h3>
  ),
  ul: ({ children }: { children?: React.ReactNode }) => (
    <ul className="my-1 ml-5 list-disc space-y-0.5">{children}</ul>
  ),
  ol: ({ children }: { children?: React.ReactNode }) => (
    <ol className="my-1 ml-5 list-decimal space-y-0.5">{children}</ol>
  ),
  li: ({ children }: { children?: React.ReactNode }) => (
    <li className="text-foreground">{children}</li>
  ),
  a: ({ children, href }: { children?: React.ReactNode; href?: string }) => (
    <a
      href={href}
      className="text-primary hover:underline"
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  ),
  strong: ({ children }: { children?: React.ReactNode }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  em: ({ children }: { children?: React.ReactNode }) => (
    <em className="text-muted-foreground italic">{children}</em>
  ),
  blockquote: ({ children }: { children?: React.ReactNode }) => (
    <blockquote className="my-2 border-border border-l-2 pl-3 text-muted-foreground italic">
      {children}
    </blockquote>
  ),
  code: ({
    className,
    children,
    ...rest
  }: {
    className?: string
    children?: React.ReactNode
  }): React.ReactElement => {
    // react-markdown passes the original mdast node on `rest.node`; a fenced
    // block carries a newline in its text, an inline span does not. We use that
    // to pick block vs inline styling because react-markdown 10 dropped the
    // old `inline` boolean prop.
    const isBlock =
      (rest as { node?: unknown }).node && /\n/.test(String(children))
    if (isBlock) {
      return <code className={`block ${className ?? ''}`}>{children}</code>
    }
    return (
      <code className="rounded bg-background/60 px-1 py-0.5 font-mono text-[0.85em] text-status-cyan">
        {children}
      </code>
    )
  },
  pre: ({ children }: { children?: React.ReactNode }) => (
    <pre className="my-2 overflow-x-auto rounded border border-border bg-background/60 p-3 font-mono text-muted-foreground text-xs">
      {children}
    </pre>
  ),
  hr: (): React.ReactElement => <hr className="my-3 border-border" />,
  table: ({ children }: { children?: React.ReactNode }) => (
    <div className="my-2 overflow-x-auto">
      <table className="border-collapse text-xs">{children}</table>
    </div>
  ),
  th: ({ children }: { children?: React.ReactNode }) => (
    <th className="border border-border px-2 py-1 text-left font-semibold text-muted-foreground">
      {children}
    </th>
  ),
  td: ({ children }: { children?: React.ReactNode }) => (
    <td className="border border-border px-2 py-1 text-foreground">
      {children}
    </td>
  ),
}

/**
 * Renders a markdown string with the dashboard's house styling (GitHub-flavored
 * markdown via remark-gfm, design-token element overrides via
 * {@link markdownComponents}). Use this anywhere user- or model-authored
 * markdown is displayed inside the app chrome so the rendering stays consistent
 * — memory entry bodies, conversation message text, etc.
 *
 * @param children - The raw markdown source to render.
 */
export function MarkdownContent({
  children,
}: {
  children: string
}): React.ReactElement {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={markdownComponents}>
      {children}
    </ReactMarkdown>
  )
}
