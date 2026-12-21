import { scrollToSection } from './utils/scroll'
import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from './contexts/AuthContext'
import { SiteFeaturesProvider } from './contexts/SiteFeaturesContext'
import { HomePage } from './pages/HomePage'

const AdminLayout = lazy(() => import('./components/admin/AdminLayout').then(m => ({ default: m.AdminLayout })))
const AuthCallbackPage = lazy(() => import('./pages/AuthCallbackPage').then(m => ({ default: m.AuthCallbackPage })))
const LoginPage = lazy(() => import('./pages/LoginPage').then(m => ({ default: m.LoginPage })))
const MySquadsPage = lazy(() => import('./pages/MySquadsPage').then(m => ({ default: m.MySquadsPage })))
const RegisterPage = lazy(() => import('./pages/RegisterPage').then(m => ({ default: m.RegisterPage })))
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage').then(m => ({ default: m.ResetPasswordPage })))
const AdminBotsPage = lazy(() => import('./pages/admin/AdminBotsPage').then(m => ({ default: m.AdminBotsPage })))
const AdminDashboardPage = lazy(() => import('./pages/admin/AdminDashboardPage').then(m => ({ default: m.AdminDashboardPage })))
const AdminReferencePage = lazy(() => import('./pages/admin/AdminReferencePage').then(m => ({ default: m.AdminReferencePage })))
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage').then(m => ({ default: m.AdminSettingsPage })))
const AdminSubmissionsPage = lazy(() => import('./pages/admin/AdminSubmissionsPage').then(m => ({ default: m.AdminSubmissionsPage })))
const AdminUsersPage = lazy(() => import('./pages/admin/AdminUsersPage').then(m => ({ default: m.AdminUsersPage })))
const AdminPlayerPoolPage = lazy(() => import('./pages/admin/AdminPlayerPoolPage').then(m => ({ default: m.AdminPlayerPoolPage })))
const AdminBlogPage = lazy(() => import('./pages/admin/AdminBlogPage').then(m => ({ default: m.AdminBlogPage })))
const BlogListPage = lazy(() => import('./pages/BlogListPage').then(m => ({ default: m.BlogListPage })))
const BlogPostPage = lazy(() => import('./pages/BlogPostPage').then(m => ({ default: m.BlogPostPage })))
const MostPickedPage = lazy(() => import('./pages/MostPickedPage').then(m => ({ default: m.MostPickedPage })))
const LeaderboardPage = lazy(() => import('./pages/LeaderboardPage').then(m => ({ default: m.LeaderboardPage })))
const ExamplesPage = lazy(() => import('./pages/ExamplesPage').then(m => ({ default: m.ExamplesPage })))
const AboutPage = lazy(() => import('./pages/AboutPage').then(m => ({ default: m.AboutPage })))
const ContactPage = lazy(() => import('./pages/ContactPage').then(m => ({ default: m.ContactPage })))
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then(m => ({ default: m.PrivacyPage })))
const TermsPage = lazy(() => import('./pages/TermsPage').then(m => ({ default: m.TermsPage })))

function AppRoutes() {
  const location = useLocation()
  const shareParam = new URLSearchParams(location.search).get('s')

  useEffect(() => {
    if (location.hash) {
      const id = location.hash.replace('#', '')
      const el = document.getElementById(id)
      if (el) {
        scrollToSection(el)
      }
    }
  }, [location.pathname, location.hash])

  return (
    <Suspense fallback={<p role="status" className="p-6">Loading…</p>}>
      <Routes>
        <Route path="/" element={<HomePage key={location.search} shareParam={shareParam} />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/my-squads" element={<MySquadsPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/stats" element={<MostPickedPage />} />
        <Route path="/leaderboard" element={<LeaderboardPage />} />
        <Route path="/examples" element={<ExamplesPage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/blog" element={<BlogListPage />} />
        <Route path="/blog/:slug" element={<BlogPostPage />} />
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminDashboardPage />} />
          <Route path="reference" element={<AdminReferencePage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="players" element={<AdminPlayerPoolPage />} />
          <Route path="blog" element={<AdminBlogPage />} />
          <Route path="bots" element={<AdminBotsPage />} />
          <Route path="submissions" element={<AdminSubmissionsPage />} />
          <Route path="users" element={<AdminUsersPage />} />
        </Route>
      </Routes>
    </Suspense>
  )
}

function App() {
  return (
    <AuthProvider>
      <SiteFeaturesProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </SiteFeaturesProvider>
    </AuthProvider>
  )
}

export default App
