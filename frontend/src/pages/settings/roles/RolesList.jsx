import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Plus,
  Lock,
  Pencil,
  Trash2,
  MoreHorizontal,
  Inbox,
  Loader2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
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
import { useRoles, useDeleteRole } from '@/lib/queries-admin';
import { usePermission } from '@/store/auth';
import CreateRoleDialog from './CreateRoleDialog';

export default function RolesList() {
  const { data, isLoading, isError, error } = useRoles();
  const remove = useDeleteRole();
  const canCreate = usePermission('role', 'create');
  const canDelete = usePermission('role', 'delete');

  const [createOpen, setCreateOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(null);

  const items = data?.items ?? [];

  function doDelete(role) {
    remove.mutate(
      { id: role.id },
      {
        onSuccess: () => {
          setConfirmDelete(null);
          toast.success(`Role ${role.key} deleted.`);
        },
        onError: (err) => {
          setConfirmDelete(null);
          if (err.code === 'role_in_use') {
            toast.error('This role is still assigned to users — unassign it first.');
          } else if (err.code === 'role_protected') {
            toast.error('System roles cannot be deleted.');
          } else {
            toast.error(err.message || 'Delete failed');
          }
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          Roles
        </h1>
        {canCreate && (
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New role
          </Button>
        )}
      </header>

      {isError && (
        <Card className="p-4 border-destructive/50 text-destructive">
          {error?.message || 'Failed to load roles.'}
        </Card>
      )}

      {!isError && !isLoading && items.length === 0 && (
        <Card className="p-12 flex flex-col items-center justify-center text-center">
          <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
          <h2 className="text-lg font-medium">No roles yet</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Roles bundle permissions you can hand out to teammates.
          </p>
          {canCreate && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              New role
            </Button>
          )}
        </Card>
      )}

      {(isLoading || items.length > 0) && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Key</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Permissions</TableHead>
                <TableHead className="w-12"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                [0, 1, 2].map((i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={4}>
                      <div className="h-6 animate-pulse rounded bg-muted" />
                    </TableCell>
                  </TableRow>
                ))}
              {items.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link
                      to={`/settings/roles/${r.key}`}
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {r.key}
                    </Link>
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="inline-flex items-center gap-2">
                      {r.name}
                      {r.key === 'admin' && (
                        <Badge variant="outline" className="gap-1">
                          <Lock className="h-3 w-3" />
                          locked
                        </Badge>
                      )}
                      {r.key !== 'admin' && r.is_system && (
                        <Badge variant="secondary">default</Badge>
                      )}
                    </span>
                    {r.description && (
                      <span className="ml-2 text-xs text-muted-foreground">
                        {r.description}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    <PermissionPreview perms={r.permissions ?? []} />
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Row actions">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild>
                          <Link to={`/settings/roles/${r.key}`}>
                            <Pencil className="h-4 w-4" />
                            {r.key === 'admin' ? 'View' : 'Edit'}
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          disabled={r.key === 'admin' || !canDelete}
                          onSelect={() => setConfirmDelete(r)}
                        >
                          <Trash2 className="h-4 w-4" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      <CreateRoleDialog open={createOpen} onOpenChange={setCreateOpen} />

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete role &quot;{confirmDelete?.key}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              Users with this role will lose its permissions. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDelete && doDelete(confirmDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete role'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function PermissionPreview({ perms }) {
  if (!perms.length) {
    return <span className="text-xs text-muted-foreground">none</span>;
  }
  const visible = perms.slice(0, 4);
  const overflow = perms.length - visible.length;
  return (
    <div className="flex flex-wrap gap-1">
      {visible.map((p) => (
        <Badge key={p} variant="secondary" className="font-mono text-[10px]">
          {p}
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
