import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import type React from 'react'
import {
  useCreateDashboardPage,
  useDashboardPages,
  useDeletePageTemplate,
  usePageTemplates,
} from '@/hooks/useQueries'
import type { DashboardPageResponse } from '@/lib/schemas'

export const Route = createFileRoute('/pages/')({
  component: PagesIndex,
})

/**
 * `/pages` — the index of user-created dashboard pages (#338 Slice 3+4).
 * Lists every page (server-persisted) and offers "New page", which creates a
 * blank page and navigates to it. Individual pages live at `/pages/$pageId`;
 * this route is the namespace's landing/list.
 *
 * Replaces the Slice-2a localStorage "Scratchpad" — page layouts now persist
 * server-side (multiple named pages, surviving a storage wipe).
 */
function PagesIndex(): React.ReactElement {
  const navigate = useNavigate()
  const pagesQuery = useDashboardPages()
  const templatesQuery = usePageTemplates()
  const createPage = useCreateDashboardPage()
  const deleteTemplate = useDeletePageTemplate()
  const pages = pagesQuery.data ?? []
  const templates = templatesQuery.data ?? []

  // Create a page (blank, or copied from a template) and open it.
  function createAndOpen(opts: { templateId?: string }): void {
    createPage.mutate(opts, {
      onSuccess: (page: DashboardPageResponse): void => {
        navigate({
          to: '/pages/$pageId',
          params: { pageId: page.page_id },
        }).catch(() => {})
      },
    })
  }

  function handleCreatePage(): void {
    createAndOpen({})
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-semibold text-foreground text-lg">Pages</h2>
          <p className="text-muted-foreground text-xs">
            Your custom dashboards, composed from the card library and saved on
            the server. Open one to edit it, or create a new blank page.
          </p>
        </div>
        <button
          type="button"
          onClick={handleCreatePage}
          disabled={createPage.isPending}
          className="shrink-0 rounded border border-border px-3 py-1 font-mono text-muted-foreground text-xs transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
        >
          + New page
        </button>
      </div>

      {templates.length > 0 && (
        <div className="space-y-2">
          <h3 className="font-semibold text-muted-foreground text-xs uppercase tracking-wide">
            Start from a template
          </h3>
          <div className="flex flex-wrap gap-2">
            {templates.map((template) => (
              <div
                key={template.template_id}
                className="flex items-center overflow-hidden rounded border border-border"
              >
                <button
                  type="button"
                  onClick={(): void =>
                    createAndOpen({ templateId: template.template_id })
                  }
                  disabled={createPage.isPending}
                  title={template.description ?? undefined}
                  className="px-3 py-1 text-foreground text-xs transition-colors hover:bg-muted disabled:opacity-50"
                >
                  {template.name}
                </button>
                {/* User templates can be deleted; built-ins are server-protected. */}
                {template.is_builtin === 0 && (
                  <button
                    type="button"
                    onClick={(): void => {
                      deleteTemplate.mutate(template.template_id)
                    }}
                    disabled={deleteTemplate.isPending}
                    aria-label={`Delete template ${template.name}`}
                    className="border-border border-l px-2 py-1 text-muted-foreground text-xs transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                  >
                    ×
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {pages.length === 0 ? (
        <button
          type="button"
          onClick={handleCreatePage}
          className="flex w-full flex-col items-center justify-center gap-2 rounded border border-border border-dashed px-6 py-16 text-center text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground"
        >
          <span className="font-medium">No pages yet</span>
          <span className="text-xs">
            Click “New page” to create your first dashboard.
          </span>
        </button>
      ) : (
        <ul className="space-y-1">
          {pages.map((page) => (
            <li key={page.page_id}>
              <Link
                to="/pages/$pageId"
                params={{ pageId: page.page_id }}
                className="flex items-center justify-between rounded border border-border px-3 py-2 text-foreground text-sm transition-colors hover:bg-muted"
              >
                <span className="font-medium">{page.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
