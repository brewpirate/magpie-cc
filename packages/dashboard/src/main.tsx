import { TanStackDevtools } from '@tanstack/react-devtools'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtoolsPanel } from '@tanstack/react-query-devtools'
import { createRouter, RouterProvider } from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { RefreshIntervalsProvider } from '@/components/RefreshIntervalsProvider'
import { isDevelopment } from '@/lib/env'
import { routeTree } from './routeTree.gen'
import './css/app.css'

/**
 * App-wide TanStack Router singleton, built from the generated route tree.
 * Wired into the provider tree below and referenced by the module
 * augmentation that registers it with the router type registry.
 */
const router = createRouter({ routeTree })
/**
 * App-wide TanStack Query client singleton. Default options set the baseline
 * cache policy (30s stale window, single retry) every query hook inherits
 * unless it overrides them.
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1 },
  },
})

/**
 * Module augmentation that registers our concrete {@link router} instance with
 * TanStack Router's type registry, so `useNavigate`, `Link`, and search-param
 * helpers across the app are typed against this app's actual route tree.
 */
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RefreshIntervalsProvider>
        <RouterProvider router={router} />
      </RefreshIntervalsProvider>
      {isDevelopment && (
        // Unified TanStack Devtools panel hosting the Query and Router
        // plugins. The Query panel reads the client from QueryClientProvider
        // context (so it must live inside it); the Router panel takes the
        // router instance explicitly.
        <TanStackDevtools
          plugins={[
            {
              name: 'TanStack Query',
              render: <ReactQueryDevtoolsPanel />,
            },
            {
              name: 'TanStack Router',
              render: <TanStackRouterDevtoolsPanel router={router} />,
            },
          ]}
        />
      )}
    </QueryClientProvider>
  </React.StrictMode>,
)
