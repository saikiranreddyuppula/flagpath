import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plus,
  MoreHorizontal,
  Users as UsersIcon,
  Inbox,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Pencil,
  KeyRound,
  UserX,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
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
  useUsers,
  useResetUserPassword,
  useDeactivateUser,
  useActivateUser,
} from '@/lib/queries-admin';
import { useAuthStore } from '@/store/auth';
import { formatRelative } from '@/lib/utils';
import InviteUserDialog from './InviteUserDialog';
import RevealKeyOnce from '../api-keys/RevealKeyOnce';
import UserDetailDrawer from './UserDetailDrawer';

function initialsFor(email, name) {
  const source = name || email || '?';
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return source.slice(0, 2).toUpperCase();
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

function RolesCell({ user }) {
  const roles = Array.isArray(user.roles) ? user.roles : [];
  if (roles.length === 0) {
    // Legacy: fall back to the single `role` column if present.
    if (user.role) {
      return (
        <Badge variant={user.role === 'admin' ? 'default' : 'secondary'}>
          {user.role}
        </Badge>
      );
    }
    return <span className="text-xs text-muted-foreground italic">none</span>;
  }
  const visible = roles.slice(0, 2);
  const overflow = roles.length - visible.length;
  return (
    <div className="flex flex-wrap gap-1">
      {visible.map((r) => (
        <Badge key={r.id || r.key} variant="secondary" className="gap-1">
          <ShieldCheck className="h-3 w-3" />
          {r.name || r.key}
        </Badge>
      ))}
      {overflow > 0 && (
        <Badge variant="outline" className="text-[10px]">
          +{overflow} more
        </Badge>
      )}
    </div>
  );
}

export default function UsersList() {
  const me = useAuthStore((s) => s.user);
  const isAdmin =
    me?.role === 'admin' ||
    (Array.isArray(me?.permissions) &&
      (me.permissions.includes('user:read') || me.permissions.includes('*:*')));

  const { data, isLoading, isError, error } = useUsers();
  const reset = useResetUserPassword();
  const deactivate = useDeactivateUser();
  const activate = useActivateUser();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(null);
  const [reveal, setReveal] = useState(null);
  const [drawerUser, setDrawerUser] = useState(null);

  if (!isAdmin) {
    return (
      <div className="flex justify-center pt-16">
        <Card className="p-8 max-w-md text-center space-y-4">
          <ShieldAlert className="h-10 w-10 text-destructive mx-auto" />
          <h2 className="text-lg font-semibold">Forbidden</h2>
          <p className="text-sm text-muted-foreground">
            You need admin privileges to manage users.
          </p>
          <Button asChild>
            <Link to="/">Back to home</Link>
          </Button>
        </Card>
      </div>
    );
  }

  const items = data?.items ?? [];

  function doDeactivate(user) {
    deactivate.mutate(
      { id: user.id },
      {
        onSuccess: () => {
          setConfirmDeactivate(null);
          toast.success(`${user.email} deactivated.`);
        },
        onError: (err) => {
          setConfirmDeactivate(null);
          toast.error(err.message || 'Deactivate failed');
        },
      },
    );
  }

  function doActivate(user) {
    activate.mutate(
      { id: user.id },
      {
        onSuccess: () => toast.success(`${user.email} activated.`),
        onError: (err) => toast.error(err.message || 'Activate failed'),
      },
    );
  }

  function doReset(user) {
    reset.mutate(
      { id: user.id },
      {
        onSuccess: (resp) => {
          const pw = resp?.initial_password || resp?.password;
          if (pw) {
            setReveal({
              secret: pw,
              title: `Reset password for ${user.email}`,
              description:
                "Share this once-only password with the user. They'll be required to change it on next login.",
              dismissLabel: "I've shared it",
            });
          } else {
            toast.success('Password reset.');
          }
        },
        onError: (err) => toast.error(err.message || 'Reset failed'),
      },
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <UsersIcon className="h-5 w-5" />
          Users
        </h1>
        <Button onClick={() => setInviteOpen(true)}>
          <Plus className="h-4 w-4" />
          Invite user
        </Button>
      </header>

      {isError && (
        <Card className="p-4 border-destructive/50 text-destructive">
          {error?.message || 'Failed to load users.'}
        </Card>
      )}

      {!isError && !isLoading && items.length === 0 && (
        <Card className="p-12 flex flex-col items-center justify-center text-center">
          <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
          <h2 className="text-lg font-medium">It&apos;s just you so far</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Invite teammates to manage flags together.
          </p>
          <Button onClick={() => setInviteOpen(true)}>
            <Plus className="h-4 w-4" />
            Invite user
          </Button>
        </Card>
      )}

      {(isLoading || items.length > 0) && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last login</TableHead>
                <TableHead className="w-12"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                [0, 1, 2].map((i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6}>
                      <div className="h-6 animate-pulse rounded bg-muted" />
                    </TableCell>
                  </TableRow>
                ))}
              {items.map((u) => {
                const isActive = u.is_active !== false;
                return (
                  <TableRow key={u.id}>
                    <TableCell>
                      <button
                        type="button"
                        className="flex items-center gap-2 text-left hover:underline"
                        onClick={() => setDrawerUser(u)}
                      >
                        <Avatar className="h-7 w-7">
                          <AvatarFallback className="text-xs">
                            {initialsFor(u.email, u.name)}
                          </AvatarFallback>
                        </Avatar>
                        <span>{u.name || '—'}</span>
                      </button>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-xs">{u.email}</span>
                    </TableCell>
                    <TableCell>
                      <RolesCell user={u} />
                    </TableCell>
                    <TableCell>
                      <StatusBadge isActive={isActive} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {u.last_login_at ? formatRelative(u.last_login_at) : 'never'}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Row actions">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => setDrawerUser(u)}>
                            <Pencil className="h-4 w-4" />
                            Edit roles
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => doReset(u)}>
                            <KeyRound className="h-4 w-4" />
                            Reset password
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          {isActive ? (
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onSelect={() => setConfirmDeactivate(u)}
                              disabled={u.id === me?.id}
                            >
                              <UserX className="h-4 w-4" />
                              Deactivate
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => doActivate(u)}>
                              <UserCheck className="h-4 w-4" />
                              Activate
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Card>
      )}

      <InviteUserDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        onCreated={(password, email) =>
          setReveal({
            secret: password,
            title: `Initial password for ${email}`,
            description:
              "Share this with the user. They'll be required to change it on first login.",
            dismissLabel: "I've shared it",
          })
        }
      />

      <RevealKeyOnce
        open={!!reveal}
        secret={reveal?.secret}
        title={reveal?.title}
        description={reveal?.description}
        dismissLabel={reveal?.dismissLabel}
        onClose={() => setReveal(null)}
      />

      <UserDetailDrawer
        open={!!drawerUser}
        onOpenChange={(o) => !o && setDrawerUser(null)}
        user={drawerUser}
      />

      <AlertDialog
        open={!!confirmDeactivate}
        onOpenChange={(o) => !o && setConfirmDeactivate(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Deactivate {confirmDeactivate?.email}?</AlertDialogTitle>
            <AlertDialogDescription>
              They&apos;ll lose access immediately. You can re-activate later — past
              actions stay in the audit log.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDeactivate && doDeactivate(confirmDeactivate)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deactivate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Deactivate'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
