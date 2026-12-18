import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { backend } from '@/api/wake'
import '@/lib/theme'
import { Layout, RequireAuth } from '@/components/layout'
import { Toaster } from '@/components/ui/sonner'
import { WakingNotice } from '@/components/waking-notice'
import History from '@/pages/history'
import Progress from '@/pages/progress'
import Home from '@/pages/home'
import Log from '@/pages/log'
import Privacy from '@/pages/privacy'
import { AuthCallback, Login, Register } from '@/pages/auth'
import Settings from '@/pages/settings'
import TemplateEdit from '@/pages/template-edit'
import './index.css'

// render's free tier sleeps when idle, so start waking it now
backend.wake()

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // 401s already redirect to /login
    onError: (err) => !(err instanceof ApiError && err.status === 401) && toast.error(err.message),
  }),
  defaultOptions: { queries: { retry: (n, err) => !(err instanceof ApiError) && n < 2 } },
})

const router = createBrowserRouter([
  { path: '/login', element: <Login /> },
  { path: '/register', element: <Register /> },
  { path: '/auth/callback', element: <AuthCallback /> },
  { path: '/privacy', element: <Privacy /> },
  {
    element: (
      <RequireAuth>
        <Layout />
      </RequireAuth>
    ),
    children: [
      { path: '/', element: <Home /> },
      { path: '/log', element: <Log /> },
      { path: '/workouts/:id/edit', element: <Log /> },
      { path: '/history', element: <History /> },
      { path: '/progress', element: <Progress /> },
      { path: '/progress/:exerciseId', element: <Progress /> },
      { path: '/settings', element: <Settings /> },
      { path: '/settings/templates/:id', element: <TemplateEdit /> },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
      <WakingNotice />
    </QueryClientProvider>
  </StrictMode>,
)
