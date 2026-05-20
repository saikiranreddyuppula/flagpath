import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Loader2,
  Plus,
  Trash2,
  Users as UsersIcon,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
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

const TEAMS_KEY = ['admin', 'teams'];

function useTeam(id) {
  return useQuery({
    queryKey: ['admin', 'teams', id],
    queryFn: () => apiFetch(`/teams/${id}`),
    enabled: Boolean(id),
  });
}

function useTeamMembers(id) {
  return useQuery({
    queryKey: ['admin', 'teams', id, 'members'],
    queryFn: () => apiFetch(`/teams/${id}/members`),
    enabled: Boolean(id),
  });
}

function useTeamRoles(id) {
  return useQuery({
    queryKey: ['admin', 'teams', id, 'roles'],
    queryFn: () => apiFetch(`/teams/${id}/roles`),
    enabled: Boolean(id),
  });
}

function useProjects() {
  return useQuery({
    queryKey: ['admin', 'projects'],
    queryFn: () => apiFetch('/projects'),
  });
}

function useUpdateTeam(id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) => apiFetch(`/teams/${id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: TEAMS_KEY });
      qc.invalidateQueries({ queryKey: ['admin', 'teams', id] });
    },
  });
}

function useAddMember(id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ user_id }) =>
      apiFetch(`/teams/${id}/members`, { method: 'POST', body: { user_id } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'teams', id, 'members'] }),
  });
}

function useRemoveMember(id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ user_id }) =>
      apiFetch(`/teams/${id}/members/${user_id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'teams', id, 'members'] }),
  });
}

function useAssignTeamRole(id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body) =>
      apiFetch(`/teams/${id}/roles`, { method: 'POST', body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'teams', id, 'roles'] }),
  });
}

function useUnassignTeamRole(id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ project_id, role_id }) =>
      apiFetch(`/teams/${id}/roles/${project_id}/${role_id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'teams', id, 'roles'] }),
  });
}

export default function TeamEdit() {
  const { teamId } = useParams();
  const canManage = usePermission('user', 'update');

  const team = useTeam(teamId);
  const members = useTeamMembers(teamId);
  const teamRoles = useTeamRoles(teamId);
  const usersQ = useUsers();
  const rolesQ = useRoles();
  const projectsQ = useProjects();

  const update = useUpdateTeam(teamId);
  const addMember = useAddMember(teamId);
  const removeMember = useRemoveMember(teamId);
  const assignRole = useAssignTeamRole(teamId);
  const unassignRole = useUnassignTeamRole(teamId);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [memberPick, setMemberPick] = useState('');
  const [projectPick, setProjectPick] = useState('');
  const [rolePick, setRolePick] = useState('');

  useEffect(() => {
    if (team.data) {
      setName(team.data.name || '');
      setDescription(team.data.description || '');
    }
  }, [team.data?.id]);

  if (team.isLoading) {
    return (
      <div className="flex h-48 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (team.isError || !team.data) {
    return (
      <Card className="p-6">
        <p className="text-sm text-destructive">
          {team.error?.message || 'Team not found.'}
        </p>
        <Button asChild variant="outline" className="mt-4">
          <Link to="/settings/teams">
            <ArrowLeft className="h-4 w-4" /> Back to teams
          </Link>
        </Button>
      </Card>
    );
  }

  const allUsers = usersQ.data?.items ?? [];
  const memberIds = new Set((members.data?.items ?? []).map((m) => m.user_id));
  const availableUsers = allUsers.filter((u) => !memberIds.has(u.id));

  const allRoles = rolesQ.data?.items ?? [];
  const allProjects = projectsQ.data?.items ?? [];

  function saveMeta() {
    update.mutate(
      { name: name.trim(), description: description.trim() || null },
      {
        onSuccess: () => toast.success('Team updated.'),
        onError: (err) => toast.error(err?.message || 'Update failed.'),
      },
    );
  }

  function doAddMember() {
    if (!memberPick) return;
    addMember.mutate(
      { user_id: memberPick },
      {
        onSuccess: () => {
          setMemberPick('');
          toast.success('Member added.');
        },
        onError: (err) => toast.error(err?.message || 'Could not add member.'),
      },
    );
  }

  function doRemoveMember(user_id) {
    removeMember.mutate(
      { user_id },
      {
        onSuccess: () => toast.success('Member removed.'),
        onError: (err) => toast.error(err?.message || 'Could not remove member.'),
      },
    );
  }

  function doAssignRole() {
    if (!projectPick || !rolePick) return;
    assignRole.mutate(
      { project_id: projectPick, role_id: rolePick },
      {
        onSuccess: () => {
          setProjectPick('');
          setRolePick('');
          toast.success('Role granted to team.');
        },
        onError: (err) => toast.error(err?.message || 'Could not grant role.'),
      },
    );
  }

  function doUnassignRole(b) {
    unassignRole.mutate(
      { project_id: b.project_id, role_id: b.role_id },
      {
        onSuccess: () => toast.success('Role revoked.'),
        onError: (err) => toast.error(err?.message || 'Could not revoke role.'),
      },
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <div>
          <Button asChild variant="ghost" size="sm" className="mb-2 -ml-3 text-muted-foreground">
            <Link to="/settings/teams">
              <ArrowLeft className="h-4 w-4" /> Teams
            </Link>
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <UsersIcon className="h-5 w-5" />
            {team.data.name}
          </h1>
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Team details</CardTitle>
          <CardDescription>Display name and a short description.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="team-name">Name</Label>
            <Input
              id="team-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!canManage}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="team-desc">Description</Label>
            <Textarea
              id="team-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={!canManage}
              rows={2}
            />
          </div>
          {canManage && (
            <div className="flex justify-end">
              <Button onClick={saveMeta} disabled={update.isPending}>
                {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Members</CardTitle>
          <CardDescription>Users in this team inherit its project roles.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canManage && (
            <div className="flex gap-2">
              <Select value={memberPick} onValueChange={setMemberPick}>
                <SelectTrigger className="flex-1">
                  <SelectValue placeholder="Pick a user" />
                </SelectTrigger>
                <SelectContent>
                  {availableUsers.length === 0 && (
                    <div className="px-2 py-1.5 text-xs text-muted-foreground">
                      No users available.
                    </div>
                  )}
                  {availableUsers.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.email}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={doAddMember} disabled={!memberPick || addMember.isPending}>
                <Plus className="h-4 w-4" />
                Add
              </Button>
            </div>
          )}

          {(members.data?.items ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No members yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Email</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(members.data?.items ?? []).map((m) => (
                  <TableRow key={m.user_id}>
                    <TableCell className="font-medium">{m.email}</TableCell>
                    <TableCell>
                      <Badge variant={m.is_active ? 'secondary' : 'outline'}>
                        {m.is_active ? 'Active' : 'Deactivated'}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      {canManage && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => doRemoveMember(m.user_id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <ShieldCheck className="h-4 w-4" /> Project roles
          </CardTitle>
          <CardDescription>
            Every member gets these roles on the selected projects.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {canManage && (
            <div className="flex flex-wrap items-center gap-2">
              <Select value={projectPick} onValueChange={setProjectPick}>
                <SelectTrigger className="w-56">
                  <SelectValue placeholder="Project" />
                </SelectTrigger>
                <SelectContent>
                  {allProjects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={rolePick} onValueChange={setRolePick}>
                <SelectTrigger className="w-56">
                  <SelectValue placeholder="Role" />
                </SelectTrigger>
                <SelectContent>
                  {allRoles.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                onClick={doAssignRole}
                disabled={!projectPick || !rolePick || assignRole.isPending}
              >
                <Plus className="h-4 w-4" /> Grant
              </Button>
            </div>
          )}

          {(teamRoles.data?.items ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">No role bindings yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead className="w-12"></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(teamRoles.data?.items ?? []).map((b) => {
                  const project = allProjects.find((p) => p.id === b.project_id);
                  const role = allRoles.find((r) => r.id === b.role_id);
                  return (
                    <TableRow key={`${b.project_id}-${b.role_id}`}>
                      <TableCell className="font-medium">
                        {project?.name || b.project_id}
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">{role?.name || b.role_id}</Badge>
                      </TableCell>
                      <TableCell>
                        {canManage && (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => doUnassignRole(b)}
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
    </div>
  );
}
