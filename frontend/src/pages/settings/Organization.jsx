import { useQuery } from '@tanstack/react-query';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Building2, Users, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '@/lib/api';

/**
 * Org-level overview. Today this is mostly a launchpad into Users / Roles
 * with a few headline counts; future iterations land org name / logo /
 * billing / SSO config here.
 */
export default function Organization() {
  const usersQ = useQuery({
    queryKey: ['admin', 'users-count'],
    queryFn: () => apiFetch('/users'),
    staleTime: 60_000,
  });
  const rolesQ = useQuery({
    queryKey: ['admin', 'roles-count'],
    queryFn: () => apiFetch('/roles'),
    staleTime: 60_000,
  });
  const projectsQ = useQuery({
    queryKey: ['admin', 'projects-count'],
    queryFn: () => apiFetch('/projects'),
    staleTime: 60_000,
  });

  const userCount = usersQ.data?.items?.length ?? 0;
  const activeUsers =
    usersQ.data?.items?.filter((u) => u.is_active !== false).length ?? userCount;
  const roleCount = rolesQ.data?.items?.length ?? 0;
  const projectCount = projectsQ.data?.items?.length ?? 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="h-5 w-5 text-primary" /> Overview
          </CardTitle>
          <CardDescription>Self-hosted Flagstone instance — single-tenant.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted-foreground">Name</dt>
              <dd className="mt-1 font-medium">Flagstone</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Edition</dt>
              <dd className="mt-1 font-medium">
                <Badge variant="secondary">OSS</Badge>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Projects</dt>
              <dd className="mt-1 font-medium">{projectCount}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Users</dt>
              <dd className="mt-1 font-medium">
                {activeUsers} active{userCount > activeUsers ? ` · ${userCount - activeUsers} deactivated` : ''}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4 w-4" /> Team members
            </CardTitle>
            <CardDescription>
              Invite teammates and decide what they can change.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <div className="text-2xl font-semibold">{userCount}</div>
            <Button asChild variant="outline">
              <Link to="/settings/users">Manage users</Link>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4" /> Roles & permissions
            </CardTitle>
            <CardDescription>
              Built-in admin / editor / viewer plus any custom roles.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <div className="text-2xl font-semibold">{roleCount}</div>
            <Button asChild variant="outline">
              <Link to="/settings/roles">Manage roles</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
