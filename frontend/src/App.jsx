import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { ThemeProvider } from 'next-themes';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Toaster } from '@/components/ui/sonner';
import AppShell from '@/components/layout/AppShell';
import RequireAuth from '@/components/RequireAuth';
import RequirePasswordChange from '@/components/RequirePasswordChange';
import Login from '@/pages/Login';
import NotFound from '@/pages/NotFound';
import RootRedirect from '@/pages/RootRedirect';
import Profile from '@/pages/profile/Profile';
import FlagsList from '@/pages/flags/FlagsList';
import FlagDetail from '@/pages/flags/FlagDetail';
import SegmentsList from '@/pages/segments/SegmentsList';
import SegmentEdit from '@/pages/segments/SegmentEdit';
import EnvironmentsList from '@/pages/environments/EnvironmentsList';
import ApiKeysList from '@/pages/api-keys/ApiKeysList';
import AuditList from '@/pages/audit/AuditList';
import UsersList from '@/pages/users/UsersList';
import WebhooksList from '@/pages/webhooks/WebhooksList';
import ProjectOverview from '@/pages/project-overview/ProjectOverview';
import PendingChangesList from '@/pages/pending-changes/PendingChangesList';
import RolesList from '@/pages/settings/roles/RolesList';
import RoleEditor from '@/pages/settings/roles/RoleEditor';
import SettingsLayout from '@/pages/settings/SettingsLayout';
import Organization from '@/pages/settings/Organization';
import Analytics from '@/pages/analytics/Analytics';
import ExperimentsList from '@/pages/experiments/ExperimentsList';
import ExperimentEdit from '@/pages/experiments/ExperimentEdit';
import ExperimentStats from '@/pages/experiments/ExperimentStats';
import StaleFlags from '@/pages/governance/StaleFlags';
import DependencyGraph from '@/pages/governance/DependencyGraph';
import TeamsList from '@/pages/settings/teams/TeamsList';
import TeamEdit from '@/pages/settings/teams/TeamEdit';
import ProjectRolesList from '@/pages/settings/project-roles/ProjectRolesList';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
  },
});

function ProtectedShell({ children }) {
  return (
    <RequireAuth>
      <RequirePasswordChange>
        <AppShell>{children}</AppShell>
      </RequirePasswordChange>
    </RequireAuth>
  );
}

function LegacyProfileRedirect() {
  const location = useLocation();
  return <Navigate to={`/profile${location.search}`} replace />;
}

export default function App() {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={150}>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route
                path="/"
                element={
                  <ProtectedShell>
                    <RootRedirect />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey"
                element={
                  <ProtectedShell>
                    <ProjectOverview />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/flags"
                element={
                  <ProtectedShell>
                    <FlagsList />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/flags/:flagKey"
                element={
                  <ProtectedShell>
                    <FlagDetail />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/segments"
                element={
                  <ProtectedShell>
                    <SegmentsList />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/segments/:segmentKey"
                element={
                  <ProtectedShell>
                    <SegmentEdit />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/environments"
                element={
                  <ProtectedShell>
                    <EnvironmentsList />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/api-keys"
                element={
                  <ProtectedShell>
                    <ApiKeysList />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/webhooks"
                element={
                  <ProtectedShell>
                    <WebhooksList />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/analytics"
                element={
                  <ProtectedShell>
                    <Analytics />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/experiments"
                element={
                  <ProtectedShell>
                    <ExperimentsList />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/experiments/:groupId"
                element={
                  <ProtectedShell>
                    <ExperimentEdit />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/flags/:flagKey/stats"
                element={
                  <ProtectedShell>
                    <ExperimentStats />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/governance/stale-flags"
                element={
                  <ProtectedShell>
                    <StaleFlags />
                  </ProtectedShell>
                }
              />
              <Route
                path="/projects/:projectKey/governance/dependency-graph"
                element={
                  <ProtectedShell>
                    <DependencyGraph />
                  </ProtectedShell>
                }
              />
              <Route
                path="/pending-changes"
                element={
                  <ProtectedShell>
                    <PendingChangesList />
                  </ProtectedShell>
                }
              />
              <Route
                path="/audit"
                element={
                  <ProtectedShell>
                    <AuditList />
                  </ProtectedShell>
                }
              />
              {/* Org-scoped settings, all under one Layout with sub-nav. */}
              <Route
                path="/settings"
                element={
                  <ProtectedShell>
                    <SettingsLayout />
                  </ProtectedShell>
                }
              >
                <Route index element={<Navigate to="organization" replace />} />
                <Route path="organization" element={<Organization />} />
                <Route path="users" element={<UsersList />} />
                <Route path="roles" element={<RolesList />} />
                <Route path="roles/:roleKey" element={<RoleEditor />} />
                <Route path="teams" element={<TeamsList />} />
                <Route path="teams/:teamId" element={<TeamEdit />} />
                <Route path="project-roles" element={<ProjectRolesList />} />
                {/* Legacy redirect — /settings/profile previously hosted user
                    preferences; those now live at /profile. */}
                <Route path="profile" element={<LegacyProfileRedirect />} />
              </Route>

              {/* User-scoped profile, NOT under SettingsLayout. */}
              <Route
                path="/profile"
                element={
                  <ProtectedShell>
                    <Profile />
                  </ProtectedShell>
                }
              />
              <Route path="*" element={<NotFound />} />
            </Routes>
            <Toaster richColors />
          </BrowserRouter>
          <ReactQueryDevtools initialIsOpen={false} />
        </TooltipProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
