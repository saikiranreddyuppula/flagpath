import { useState } from 'react';
import { Loader2, Plus, ShieldCheck, X, UserCheck, UserX } from 'lucide-react';
import { toast } from 'sonner';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  useUserRoles,
  useUnassignRole,
  useDeactivateUser,
  useActivateUser,
} from '@/lib/queries-admin';
import { formatRelative } from '@/lib/utils';
import AssignRoleDialog from './AssignRoleDialog';

function initialsFor(email, name) {
  const source = name || email || '?';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

export default function UserDetailDrawer({ open, onOpenChange, user }) {
  const enabled = open && Boolean(user?.id);
  const { data, isLoading, isError } = useUserRoles(enabled ? user.id : null);
  const unassign = useUnassignRole();
  const deactivate = useDeactivateUser();
  const activate = useActivateUser();

  const [assignOpen, setAssignOpen] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  const roles = data?.items ?? data?.roles ?? [];
  const isActive = user?.is_active !== false; // default true (back-compat)

  function doUnassign(role) {
    if (!user?.id) return;
    unassign.mutate(
      { userId: user.id, roleId: role.id },
      {
        onSuccess: () => toast.success(`Removed ${role.key} from ${user.email}.`),
        onError: (err) => toast.error(err.message || 'Unassign failed'),
      },
    );
  }

  function doDeactivate() {
    if (!user?.id) return;
    deactivate.mutate(
      { id: user.id },
      {
        onSuccess: () => {
          setConfirmDeactivate(false);
          toast.success(`${user.email} deactivated.`);
          onOpenChange(false);
        },
        onError: (err) => {
          setConfirmDeactivate(false);
          toast.error(err.message || 'Deactivate failed');
        },
      },
    );
  }

  function doActivate() {
    if (!user?.id) return;
    activate.mutate(
      { id: user.id },
      {
        onSuccess: () => toast.success(`${user.email} activated.`),
        onError: (err) => toast.error(err.message || 'Activate failed'),
      },
    );
  }

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-3">
              <Avatar className="h-9 w-9">
                <AvatarFallback className="text-xs">
                  {initialsFor(user?.email, user?.name)}
                </AvatarFallback>
              </Avatar>
              <span className="flex-1">{user?.name || user?.email || 'User'}</span>
              <StatusBadge isActive={isActive} />
            </SheetTitle>
            <SheetDescription>
              <span className="font-mono text-xs">{user?.email}</span>
              {user?.last_login_at && (
                <span className="ml-2 text-xs text-muted-foreground">
                  · last login {formatRelative(user.last_login_at)}
                </span>
              )}
            </SheetDescription>
          </SheetHeader>

          <Separator className="my-4" />

          <section className="space-y-3">
            <header className="flex items-center justify-between">
              <h3 className="text-sm font-medium flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" />
                Roles
              </h3>
              <Button size="sm" variant="outline" onClick={() => setAssignOpen(true)}>
                <Plus className="h-4 w-4" />
                Add role
              </Button>
            </header>
            {isLoading && (
              <p className="text-sm text-muted-foreground">Loading roles…</p>
            )}
            {isError && (
              <p className="text-sm text-destructive">Failed to load roles.</p>
            )}
            {!isLoading && !isError && roles.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No roles assigned. Click <em>Add role</em> to grant permissions.
              </p>
            )}
            {!isLoading &&
              roles.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-md border bg-card px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm font-medium">{r.name}</span>
                    <code className="font-mono text-xs text-muted-foreground">
                      {r.key}
                    </code>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Remove ${r.key}`}
                    onClick={() => doUnassign(r)}
                    disabled={unassign.isPending}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ))}
          </section>

          <Separator className="my-6" />

          <section className="space-y-3">
            <h3 className="text-sm font-medium">Account status</h3>
            {isActive ? (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  Deactivating prevents login but keeps history intact. The user can
                  be re-activated later.
                </p>
                <Button
                  variant="outline"
                  className="text-destructive hover:text-destructive"
                  onClick={() => setConfirmDeactivate(true)}
                  disabled={deactivate.isPending}
                >
                  <UserX className="h-4 w-4" />
                  Deactivate user
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">
                  This account is deactivated{' '}
                  {user?.deactivated_at && (
                    <>(since {formatRelative(user.deactivated_at)})</>
                  )}
                  . Login attempts will return <code>user_inactive</code>.
                </p>
                <Button onClick={doActivate} disabled={activate.isPending}>
                  {activate.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <UserCheck className="h-4 w-4" />
                  )}
                  Activate user
                </Button>
              </div>
            )}
          </section>
        </SheetContent>
      </Sheet>

      <AssignRoleDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        user={user}
        currentRoleIds={roles.map((r) => r.id)}
      />

      <AlertDialog open={confirmDeactivate} onOpenChange={setConfirmDeactivate}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate {user?.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              They&apos;ll lose access immediately. You can re-activate later — past actions
              stay in the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={doDeactivate}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deactivate.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                'Deactivate'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function StatusBadge({ isActive }) {
  return isActive ? (
    <Badge variant="secondary" className="bg-primary/10 text-primary">
      Active
    </Badge>
  ) : (
    <Badge variant="outline" className="text-muted-foreground">
      Deactivated
    </Badge>
  );
}
