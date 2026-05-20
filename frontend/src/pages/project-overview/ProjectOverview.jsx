import { useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Flag,
  Users,
  Layers,
  KeyRound,
  Plus,
  Inbox,
  History,
  Clock,
  Archive,
  FolderKanban,
} from 'lucide-react';

import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';

import { useFlags, useSegments, useEnvironments } from '@/lib/queries';
import { formatRelative } from '@/lib/utils';

function initialsFor(email) {
  if (!email) return 'SY';
  const at = email.indexOf('@');
  const name = at > 0 ? email.slice(0, at) : email;
  const parts = name.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function actionLabel(action) {
  if (!action) return 'changed';
  const last = action.split('.').pop();
  const map = {
    toggle: 'toggled',
    targeting: 'updated targeting on',
    created: 'created',
    updated: 'updated',
    deleted: 'deleted',
    rotated: 'rotated',
    invited: 'invited',
    role_changed: 'changed role of',
    requested: 'requested change to',
    approved: 'approved',
    rejected: 'rejected',
    fired: 'fired',
    cancelled: 'cancelled',
    login: 'logged in',
    logout: 'logged out',
    password_changed: 'changed password',
  };
  return map[last] || last.replace(/_/g, ' ');
}

function actionVariant(action) {
  if (!action) return 'outline';
  if (action.endsWith('.created')) return 'default';
  if (action.endsWith('.deleted')) return 'destructive';
  if (action.endsWith('.toggle')) return 'secondary';
  return 'outline';
}

function StatCard({ icon: Icon, title, value, hint }) {
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {title}
        </CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-semibold tracking-tight">{value}</div>
        {hint && (
          <p className="text-xs text-muted-foreground mt-1">{hint}</p>
        )}
      </CardContent>
    </Card>
  );
}

function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader className="pb-2">
        <Skeleton className="h-4 w-24" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-7 w-16" />
      </CardContent>
    </Card>
  );
}

function QuickActionButton({ to, icon: Icon, label }) {
  return (
    <Button asChild variant="secondary" className="justify-start gap-2">
      <Link to={to}>
        <Icon className="h-4 w-4" />
        {label}
      </Link>
    </Button>
  );
}

export default function ProjectOverview() {
  const { projectKey } = useParams();
  const navigate = useNavigate();

  const projectsQ = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch('/projects'),
    staleTime: 60_000,
  });
  const project = useMemo(() => {
    return (projectsQ.data?.items || []).find((p) => p.key === projectKey);
  }, [projectsQ.data, projectKey]);

  const flagsQ = useFlags(projectKey, { archived: true });
  const segmentsQ = useSegments(projectKey);
  const environmentsQ = useEnvironments(projectKey);

  const auditQ = useQuery({
    queryKey: ['project-overview-audit', project?.id],
    queryFn: () => {
      const s = new URLSearchParams({ limit: '10' });
      if (project?.id) s.set('project_id', project.id);
      return apiFetch(`/audit?${s.toString()}`);
    },
    enabled: Boolean(project?.id),
  });

  const flags = flagsQ.data?.items || [];
  const liveFlags = flags.filter((f) => !f.archived);
  const archivedFlags = flags.filter((f) => f.archived);
  const segments = segmentsQ.data?.items || [];
  const environments = environmentsQ.data?.items || [];
  const auditItems = auditQ.data?.items || [];

  const lastActivity = auditItems[0]?.created_at;

  const projectMissing = !projectsQ.isLoading && !project;

  if (projectMissing) {
    return (
      <div className="space-y-6">
        <Alert variant="destructive">
          <AlertDescription>
            Project <code className="font-mono">{projectKey}</code> not found.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const flagsLoading = flagsQ.isLoading;
  const segmentsLoading = segmentsQ.isLoading;
  const environmentsLoading = environmentsQ.isLoading;
  const auditLoading = auditQ.isLoading || (!project && projectsQ.isLoading);

  return (
    <div className="space-y-6">
      <header className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2 min-w-0">
              <FolderKanban className="h-5 w-5 text-muted-foreground shrink-0" />
              <span className="truncate">{project?.name || projectKey}</span>
            </h1>
            <Badge variant="outline" className="font-mono text-xs">
              {projectKey}
            </Badge>
          </div>
          {project?.description && (
            <p className="text-sm text-muted-foreground max-w-2xl">
              {project.description}
            </p>
          )}
        </div>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {flagsLoading ? (
          <StatCardSkeleton />
        ) : (
          <StatCard
            icon={Flag}
            title="Flags"
            value={liveFlags.length}
            hint={
              archivedFlags.length > 0
                ? `${archivedFlags.length} archived`
                : 'All live'
            }
          />
        )}
        {segmentsLoading ? (
          <StatCardSkeleton />
        ) : (
          <StatCard icon={Users} title="Segments" value={segments.length} />
        )}
        {environmentsLoading ? (
          <StatCardSkeleton />
        ) : (
          <StatCard
            icon={Layers}
            title="Environments"
            value={environments.length}
          />
        )}
        {auditLoading ? (
          <StatCardSkeleton />
        ) : (
          <StatCard
            icon={Clock}
            title="Last activity"
            value={lastActivity ? formatRelative(lastActivity) : '—'}
            hint={lastActivity ? 'across this project' : 'No activity yet'}
          />
        )}
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <div className="space-y-1">
              <CardTitle className="text-base flex items-center gap-2">
                <History className="h-4 w-4 text-muted-foreground" />
                Recent activity
              </CardTitle>
              <CardDescription>
                Latest changes scoped to this project.
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/audit">View all</Link>
            </Button>
          </CardHeader>
          <CardContent className="pt-0">
            {auditQ.isError ? (
              <Alert variant="destructive">
                <AlertDescription>
                  Couldn&apos;t load activity.
                  {auditQ.error?.message ? ` ${auditQ.error.message}` : ''}
                </AlertDescription>
              </Alert>
            ) : auditLoading ? (
              <div className="space-y-2">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-10 animate-pulse rounded bg-muted"
                  />
                ))}
              </div>
            ) : auditItems.length === 0 ? (
              <div className="py-8 flex flex-col items-center text-center text-muted-foreground">
                <Inbox className="h-8 w-8 mb-2" />
                <p className="text-sm">No activity yet.</p>
                <p className="text-xs">
                  Changes you and your team make will show up here.
                </p>
              </div>
            ) : (
              <ul className="divide-y">
                {auditItems.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex items-start gap-3 py-2.5"
                  >
                    <Avatar className="h-7 w-7 shrink-0">
                      <AvatarFallback className="text-[10px]">
                        {initialsFor(entry.actor_email)}
                      </AvatarFallback>
                    </Avatar>
                    <div className="flex-1 min-w-0 text-sm">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium truncate max-w-[180px]">
                          {entry.actor_email || 'system'}
                        </span>
                        <Badge
                          variant={actionVariant(entry.action)}
                          className="font-mono text-[10px]"
                        >
                          {actionLabel(entry.action)}
                        </Badge>
                        {entry.resource_type && (
                          <code className="font-mono text-xs text-muted-foreground">
                            {entry.resource_type}
                            {entry.resource_id
                              ? `/${entry.resource_id.slice(0, 8)}`
                              : ''}
                          </code>
                        )}
                        <span className="ml-auto text-xs text-muted-foreground">
                          {formatRelative(entry.created_at)}
                        </span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Quick actions</CardTitle>
            <CardDescription>
              Common things you might want to do next.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2">
            <QuickActionButton
              to={`/projects/${projectKey}/flags`}
              icon={Plus}
              label="New flag"
            />
            <QuickActionButton
              to={`/projects/${projectKey}/segments`}
              icon={Plus}
              label="New segment"
            />
            <QuickActionButton
              to={`/projects/${projectKey}/environments`}
              icon={Layers}
              label="Manage environments"
            />
            <QuickActionButton
              to={`/projects/${projectKey}/api-keys`}
              icon={KeyRound}
              label="Manage API keys"
            />
          </CardContent>
        </Card>
      </section>

      <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Flag className="h-4 w-4 text-muted-foreground" />
              Latest flags
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {flagsLoading ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : liveFlags.length === 0 ? (
              <div className="py-4 text-center text-sm text-muted-foreground">
                <Inbox className="h-6 w-6 mx-auto mb-1" />
                No flags yet.
                <div className="mt-2">
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() => navigate(`/projects/${projectKey}/flags`)}
                  >
                    Create one
                  </Button>
                </div>
              </div>
            ) : (
              <ul className="space-y-1">
                {liveFlags.slice(0, 5).map((f) => (
                  <li key={f.id}>
                    <Link
                      to={`/projects/${projectKey}/flags/${f.key}`}
                      className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60"
                    >
                      <span className="truncate text-sm font-medium">
                        {f.name}
                      </span>
                      <code className="font-mono text-xs text-muted-foreground truncate">
                        {f.key}
                      </code>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              Segments
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {segmentsLoading ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : segments.length === 0 ? (
              <div className="py-4 text-center text-sm text-muted-foreground">
                <Inbox className="h-6 w-6 mx-auto mb-1" />
                No segments yet.
                <div className="mt-2">
                  <Button
                    variant="link"
                    size="sm"
                    onClick={() =>
                      navigate(`/projects/${projectKey}/segments`)
                    }
                  >
                    Create one
                  </Button>
                </div>
              </div>
            ) : (
              <ul className="space-y-1">
                {segments.slice(0, 5).map((s) => (
                  <li key={s.id}>
                    <Link
                      to={`/projects/${projectKey}/segments/${s.key}`}
                      className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 hover:bg-muted/60"
                    >
                      <span className="truncate text-sm font-medium">
                        {s.name}
                      </span>
                      <code className="font-mono text-xs text-muted-foreground truncate">
                        {s.key}
                      </code>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Layers className="h-4 w-4 text-muted-foreground" />
              Environments
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-0">
            {environmentsLoading ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-8 w-full" />
                ))}
              </div>
            ) : environments.length === 0 ? (
              <div className="py-4 text-center text-sm text-muted-foreground">
                <Inbox className="h-6 w-6 mx-auto mb-1" />
                No environments.
              </div>
            ) : (
              <ul className="space-y-1">
                {environments.map((e) => (
                  <li
                    key={e.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 text-sm"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span
                        className="h-2 w-2 rounded-full inline-block shrink-0"
                        style={{ background: e.color || '#94a3b8' }}
                      />
                      <span className="truncate font-medium">{e.name}</span>
                    </span>
                    <code className="font-mono text-xs text-muted-foreground truncate">
                      {e.key}
                    </code>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </section>

      {archivedFlags.length > 0 && (
        <section className="text-xs text-muted-foreground flex items-center gap-1">
          <Archive className="h-3.5 w-3.5" />
          {archivedFlags.length} archived flag{archivedFlags.length === 1 ? '' : 's'} hidden by default.
        </section>
      )}
    </div>
  );
}
