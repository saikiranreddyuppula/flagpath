import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ShieldCheck,
  Plus,
  Trash2,
  FolderKanban,
  Loader2,
  Users as UsersIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { apiFetch } from '@/lib/api';
import { useRoles, useUsers } from '@/lib/queries-admin';
import { usePermission } from '@/store/auth';

function useProjects() {
  return useQuery({
    queryKey: ['admin', 'projects'],
    queryFn: () => apiFetch('/projects'),
  });
}

function useTeams() {
  return useQuery({
    queryKey: ['admin', 'teams'],
    queryFn: () => apiFetch('/teams'),
  });
}

function useProjectBindings(projectId) {
  return useQuery({
    queryKey: ['admin', 'project-bindings', projectId],
    queryFn: () => apiFetch(`/projects/${projectId}/role-bindings`),
    enabled: Boolean(projectId),
  });
}

function useGrantUserRole(projectId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ user_id, role_id }) =>
      apiFetch(`/projects/${projectId}/users/${user_id}/roles`, {
        method: 'POST',
        body: { role_id },
      }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['admin', 'project-bindings', projectId] }),
  });
}

function useRevokeUserRole(projectId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ user_id, role_id }) =>
      apiFetch(`/projects/${projectId}/users/${user_id}/roles/${role_id}`, {
        method: 'DELETE',
      }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['admin', 'project-bindings', projectId] }),
  });
}

function useGrantTeamRole(projectId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ team_id, role_id }) =>
      apiFetch(`/projects/${projectId}/teams/${team_id}/roles`, {
        method: 'POST',
        body: { role_id },
      }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['admin', 'project-bindings', projectId] }),
  });
}

function useRevokeTeamRole(projectId) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ team_id, role_id }) =>
      apiFetch(`/projects/${projectId}/teams/${team_id}/roles/${role_id}`, {
        method: 'DELETE',
      }),
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ['admin', 'project-bindings', projectId] }),
  });
}

export default function ProjectRolesList() {
  const canManage = usePermission('role', 'update');
  const projectsQ = useProjects();
  const usersQ = useUsers();
  const teamsQ = useTeams();
  const rolesQ = useRoles();

  const [projectId, setProjectId] = useState('');
  const bindingsQ = useProjectBindings(projectId);

  const grantUser = useGrantUserRole(projectId);
  const revokeUser = useRevokeUserRole(projectId);
  const grantTeam = useGrantTeamRole(projectId);
  const revokeTeam = useRevokeTeamRole(projectId);

  const [userPick, setUserPick] = useState('');
  const [userRolePick, setUserRolePick] = useState('');
  const [teamPick, setTeamPick] = useState('');
  const [teamRolePick, setTeamRolePick] = useState('');

  const projects = projectsQ.data?.items ?? [];
  const users = usersQ.data?.items ?? [];
  const teams = teamsQ.data?.items ?? [];
  const roles = rolesQ.data?.items ?? [];

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);
  const roleMap = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);

  function doGrantUser() {
    if (!userPick || !userRolePick) return;
    grantUser.mutate(
      { user_id: userPick, role_id: userRolePick },
      {
        onSuccess: () => {
          setUserPick('');
          setUserRolePick('');
          toast.success('Role granted.');
        },
        onError: (err) => toast.error(err?.message || 'Could not grant role.'),
      },
    );
  }

  function doGrantTeam() {
    if (!teamPick || !teamRolePick) return;
    grantTeam.mutate(
      { team_id: teamPick, role_id: teamRolePick },
      {
        onSuccess: () => {
          setTeamPick('');
          setTeamRolePick('');
          toast.success('Role granted to team.');
        },
        onError: (err) => toast.error(err?.message || 'Could not grant role.'),
      },
    );
  }

  const userBindings = bindingsQ.data?.users ?? [];
  const teamBindings = bindingsQ.data?.teams ?? [];

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          Project roles
        </h1>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <FolderKanban className="h-4 w-4" /> Project
          </CardTitle>
          <CardDescription>
            Pick a project to see who has roles scoped to it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Select value={projectId} onValueChange={setProjectId}>
            <SelectTrigger className="max-w-md">
              <SelectValue placeholder="Select a project" />
            </SelectTrigger>
            <SelectContent>
              {projects.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      {projectId && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Users</CardTitle>
              <CardDescription>
                Direct grants to individual users on this project.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canManage && (
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={userPick} onValueChange={setUserPick}>
                    <SelectTrigger className="w-64">
                      <SelectValue placeholder="User" />
                    </SelectTrigger>
                    <SelectContent>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.email}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={userRolePick} onValueChange={setUserRolePick}>
                    <SelectTrigger className="w-56">
                      <SelectValue placeholder="Role" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={doGrantUser}
                    disabled={!userPick || !userRolePick || grantUser.isPending}
                  >
                    <Plus className="h-4 w-4" /> Grant
                  </Button>
                </div>
              )}

              {bindingsQ.isLoading ? (
                <div className="flex h-12 items-center text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : userBindings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No user bindings yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>User</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead className="w-12"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {userBindings.map((b) => {
                      const u = userMap.get(b.user_id);
                      const r = roleMap.get(b.role_id);
                      return (
                        <TableRow key={`${b.user_id}-${b.role_id}`}>
                          <TableCell className="font-medium">
                            {u?.email || b.user_id}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary">{r?.name || b.role_id}</Badge>
                          </TableCell>
                          <TableCell>
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  revokeUser.mutate({
                                    user_id: b.user_id,
                                    role_id: b.role_id,
                                  })
                                }
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <UsersIcon className="h-4 w-4" /> Teams
              </CardTitle>
              <CardDescription>
                Bind a team to a role. Every team member inherits the role on this project.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {canManage && (
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={teamPick} onValueChange={setTeamPick}>
                    <SelectTrigger className="w-64">
                      <SelectValue placeholder="Team" />
                    </SelectTrigger>
                    <SelectContent>
                      {teams.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={teamRolePick} onValueChange={setTeamRolePick}>
                    <SelectTrigger className="w-56">
                      <SelectValue placeholder="Role" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={doGrantTeam}
                    disabled={!teamPick || !teamRolePick || grantTeam.isPending}
                  >
                    <Plus className="h-4 w-4" /> Grant
                  </Button>
                </div>
              )}

              {bindingsQ.isLoading ? (
                <div className="flex h-12 items-center text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
              ) : teamBindings.length === 0 ? (
                <p className="text-sm text-muted-foreground">No team bindings yet.</p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Team</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead className="w-12"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {teamBindings.map((b) => {
                      const t = teamMap.get(b.team_id);
                      const r = roleMap.get(b.role_id);
                      return (
                        <TableRow key={`${b.team_id}-${b.role_id}`}>
                          <TableCell className="font-medium">
                            {t?.name || b.team_id}
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary">{r?.name || b.role_id}</Badge>
                          </TableCell>
                          <TableCell>
                            {canManage && (
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() =>
                                  revokeTeam.mutate({
                                    team_id: b.team_id,
                                    role_id: b.role_id,
                                  })
                                }
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
