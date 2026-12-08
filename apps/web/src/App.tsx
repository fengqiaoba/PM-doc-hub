import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AppShell } from './components/AppShell';
import { ToastProvider } from './components/Toast';
import { AuthProvider, useAuth } from './lib/auth';
import { getBasePath } from './lib/api';
import { ChangePasswordPage } from './pages/ChangePasswordPage';
import { DepartmentDocumentsPage } from './pages/DepartmentDocumentsPage';
import { DepartmentPage } from './pages/DepartmentPage';
import { DocumentReaderPage } from './pages/DocumentReaderPage';
import { DocumentSharePage } from './pages/DocumentSharePage';
import { DocumentsPage } from './pages/DocumentsPage';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { ProjectDocumentsIndexPage } from './pages/ProjectDocumentsIndexPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { RegisterPage } from './pages/RegisterPage';
import { ShareGatePage } from './pages/ShareGatePage';
import { SquarePage } from './pages/SquarePage';
import { StandaloneDocumentPreviewPage } from './pages/StandaloneDocumentPreviewPage';
import { AdminAnalyticsPage } from './pages/admin/AdminAnalyticsPage';
import { AdminCategoriesPage } from './pages/admin/AdminCategoriesPage';
import { AdminInvitationsPage } from './pages/admin/AdminInvitationsPage';
import { AdminLoginLogsPage } from './pages/admin/AdminLoginLogsPage';
import { AdminOrganizationPage } from './pages/admin/AdminOrganizationPage';

function ProtectedShell({
  children,
  adminOnly = false,
}: {
  children: React.ReactNode;
  adminOnly?: boolean;
}) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#f5f4f0] text-[13.5px] text-[#9a948a]">
        正在加载工作台...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (user.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  if (adminOnly && user.role !== 'super_admin' && user.role !== 'dept_admin') {
    return <Navigate to="/projects" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function PublicAuthRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (user) {
    return <Navigate to={user.mustChangePassword ? '/change-password' : '/projects'} replace />;
  }
  return <>{children}</>;
}

function ForceChangePasswordGuard({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter basename={getBasePath() || '/'}>
          <Routes>
            <Route
              path="/login"
              element={
                <PublicAuthRoute>
                  <LoginPage />
                </PublicAuthRoute>
              }
            />
            <Route
              path="/register"
              element={
                <PublicAuthRoute>
                  <RegisterPage />
                </PublicAuthRoute>
              }
            />
            <Route
              path="/change-password"
              element={
                <ForceChangePasswordGuard>
                  <ChangePasswordPage />
                </ForceChangePasswordGuard>
              }
            />
            <Route path="/share-gate/:shareCode" element={<ShareGatePage />} />
            <Route path="/d/:shareCode" element={<DocumentSharePage />} />

            <Route
              path="/projects"
              element={
                <ProtectedShell>
                  <ProjectsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/documents"
              element={
                <ProtectedShell>
                  <DocumentsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/department-documents"
              element={
                <ProtectedShell>
                  <DepartmentDocumentsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/documents/:id"
              element={
                <ProtectedShell>
                  <StandaloneDocumentPreviewPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/projects/:id/documents"
              element={
                <ProtectedShell>
                  <ProjectDocumentsIndexPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/projects/:id/documents/:kind"
              element={
                <ProtectedShell>
                  <DocumentReaderPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/square"
              element={
                <ProtectedShell>
                  <SquarePage />
                </ProtectedShell>
              }
            />
            <Route
              path="/department"
              element={
                <ProtectedShell>
                  <DepartmentPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedShell>
                  <ProfilePage />
                </ProtectedShell>
              }
            />

            <Route
              path="/admin/categories"
              element={
                <ProtectedShell adminOnly>
                  <AdminCategoriesPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/admin/organization"
              element={
                <ProtectedShell adminOnly>
                  <AdminOrganizationPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/admin/invitations"
              element={
                <ProtectedShell adminOnly>
                  <AdminInvitationsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/admin/analytics"
              element={
                <ProtectedShell adminOnly>
                  <AdminAnalyticsPage />
                </ProtectedShell>
              }
            />
            <Route
              path="/admin/login-logs"
              element={
                <ProtectedShell adminOnly>
                  <AdminLoginLogsPage />
                </ProtectedShell>
              }
            />

            <Route path="*" element={<Navigate to="/projects" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
