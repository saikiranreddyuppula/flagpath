import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useRoles, useUpdateRole } from '@/lib/queries-admin';
import { usePermission } from '@/store/auth';
import PermissionMatrix from './PermissionMatrix';

export default function RoleEditor() {
  const { roleKey } = useParams();
  const { data, isLoading, isError, error } = useRoles();
  const update = useUpdateRole();
  const canUpdate = usePermission('role', 'update');

  // Local draft state — the matrix is large, batch saves on click.
  const [draftName, setDraftName] = useState('');
  const [draftDescription, setDraftDescription] = useState('');
  const [draftPerms, setDraftPerms] = useState([]);

  const role = (data?.items ?? []).find((r) => r.key === roleKey);
  const isLocked = role?.key === 'admin';
  const readOnly = isLocked || !canUpdate;

  useEffect(() => {
    if (!role) return;
    setDraftName(role.name ?? '');
    setDraftDescription(role.description ?? '');
    setDraftPerms(Array.isArray(role.permissions) ? role.permissions : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role?.id]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-muted" />
        <Card className="p-6 space-y-3">
          <div className="h-6 w-1/3 animate-pulse rounded bg-muted" />
          <div className="h-48 animate-pulse rounded bg-muted" />
        </Card>
      </div>
    );
  }

  if (isError) {
    return (
      <Card className="p-4 border-destructive/50 text-destructive">
        {error?.message || 'Failed to load role.'}
      </Card>
    );
  }

  if (!role) {
    return (
      <Card className="p-6">
        <h2 className="text-lg font-medium">Role not found</h2>
        <p className="text-sm text-muted-foreground mb-4">
          We couldn&apos;t find a role with key{' '}
          <code className="font-mono">{roleKey}</code>.
        </p>
        <Button asChild>
          <Link to="/settings/roles">
            <ArrowLeft className="h-4 w-4" />
            Back to roles
          </Link>
        </Button>
      </Card>
    );
  }

  const dirty =
    draftName !== role.name ||
    (draftDescription || '') !== (role.description || '') ||
    JSON.stringify(draftPerms) !== JSON.stringify(role.permissions ?? []);

  function save() {
    update.mutate(
      {
        id: role.id,
        name: draftName,
        description: draftDescription || null,
        permissions: draftPerms,
      },
      {
        onSuccess: () => toast.success(`Role ${role.key} saved.`),
        onError: (err) => {
          if (err.code === 'role_protected') {
            toast.error('System roles are immutable.');
          } else {
            toast.error(err.message || 'Save failed');
          }
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <header className="space-y-3">
        <Button asChild variant="ghost" size="sm">
          <Link to="/settings/roles">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
        </Button>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5" />
            <h1 className="text-2xl font-semibold tracking-tight">{role.name}</h1>
            <code className="font-mono text-sm text-muted-foreground">{role.key}</code>
            {isLocked && (
              <Badge variant="outline" className="gap-1">
                <Lock className="h-3 w-3" />
                locked
              </Badge>
            )}
            {!isLocked && role.is_system && (
              <Badge variant="secondary">default</Badge>
            )}
          </div>
          {!readOnly && (
            <Button disabled={!dirty || update.isPending} onClick={save}>
              {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save changes'}
            </Button>
          )}
        </div>
      </header>

      <Card className="p-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="role-name">Name</Label>
          <Input
            id="role-name"
            value={draftName}
            disabled={readOnly}
            onChange={(e) => setDraftName(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="role-desc">Description</Label>
          <Textarea
            id="role-desc"
            rows={2}
            value={draftDescription}
            disabled={readOnly}
            onChange={(e) => setDraftDescription(e.target.value)}
          />
        </div>
      </Card>

      <Card className="p-6 space-y-4">
        <div>
          <h2 className="text-lg font-medium">Permissions</h2>
          <p className="text-sm text-muted-foreground">
            Toggle the resource×action combinations this role should have. Use the
            wildcards on the right and bottom for shortcuts.
          </p>
        </div>
        <PermissionMatrix
          value={draftPerms}
          onChange={setDraftPerms}
          readOnly={readOnly}
        />
      </Card>
    </div>
  );
}
