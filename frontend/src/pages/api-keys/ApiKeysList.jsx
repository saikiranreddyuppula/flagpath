import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Plus, MoreHorizontal, KeyRound, Inbox, Loader2, RotateCw, Trash2, SlidersHorizontal } from 'lucide-react';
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
import { formatRelative } from '@/lib/utils';
import {
  useApiKeys,
  useEnvironments,
  useRotateApiKey,
  useDeleteApiKey,
} from '@/lib/queries-admin';
import { toastError } from '@/lib/toast-error';
import { ErrorMessage } from '@/components/ErrorMessage';
import CreateApiKeyDialog from './CreateApiKeyDialog';
import EditApiKeyDialog from './EditApiKeyDialog';
import RevealKeyOnce from './RevealKeyOnce';

function KindBadge({ kind }) {
  const colors = {
    server: 'default',
    client: 'secondary',
    sdk: 'outline',
  };
  return <Badge variant={colors[kind] || 'outline'}>{kind}</Badge>;
}

function maskedPrefix(prefix) {
  if (!prefix) return '';
  return `${prefix}…`;
}

function ScopeChips({ scopes }) {
  if (!scopes || !scopes.length) {
    return <span className="text-xs text-muted-foreground italic">none</span>;
  }
  const visible = scopes.slice(0, 2);
  const overflow = scopes.length - visible.length;
  return (
    <div className="flex flex-wrap gap-1">
      {visible.map((s) => (
        <Badge key={s} variant="secondary" className="font-mono text-[10px]">
          {s}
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

export default function ApiKeysList() {
  const { projectKey } = useParams();
  const { data, isLoading, isError, error } = useApiKeys(projectKey);
  const envs = useEnvironments(projectKey);
  const rotate = useRotateApiKey(projectKey);
  const remove = useDeleteApiKey(projectKey);

  const [createOpen, setCreateOpen] = useState(false);
  const [revealSecret, setRevealSecret] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [confirmRotate, setConfirmRotate] = useState(null);
  const [editing, setEditing] = useState(null);

  const items = data?.items ?? [];
  const envMap = new Map((envs.data?.items ?? []).map((e) => [e.id, e]));

  function doRotate(key) {
    rotate.mutate(
      { id: key.id },
      {
        onSuccess: (resp) => {
          setConfirmRotate(null);
          if (resp?.key) {
            setRevealSecret({
              secret: resp.key,
              title: `Rotated — copy ${key.name}'s new key`,
            });
          }
          toast.success(`${key.name} rotated.`);
        },
        onError: (err) => {
          setConfirmRotate(null);
          toastError(err, { resource: 'API key', action: 'rotate this API key' });
        },
      },
    );
  }

  function doDelete(key) {
    remove.mutate(
      { id: key.id },
      {
        onSuccess: () => {
          setConfirmDelete(null);
          toast.success(`${key.name} revoked.`);
        },
        onError: (err) => {
          setConfirmDelete(null);
          toastError(err, { resource: 'API key', action: 'revoke this API key' });
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <KeyRound className="h-5 w-5" />
          API keys
        </h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New key
        </Button>
      </header>

      {isError && <ErrorMessage error={error} ctx={{ resource: 'API key' }} />}

      {!isError && !isLoading && items.length === 0 && (
        <Card className="p-12 flex flex-col items-center justify-center text-center">
          <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
          <h2 className="text-lg font-medium">No API keys yet</h2>
          <p className="text-sm text-muted-foreground mb-4">
            SDKs need a key to fetch flag config. Keys are scoped to one environment.
          </p>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New key
          </Button>
        </Card>
      )}

      {(isLoading || items.length > 0) && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Environment</TableHead>
                <TableHead>Scopes</TableHead>
                <TableHead>Prefix</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Last used</TableHead>
                <TableHead className="w-12"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                [0, 1, 2].map((i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={8}>
                      <div className="h-6 animate-pulse rounded bg-muted" />
                    </TableCell>
                  </TableRow>
                ))}
              {items.map((k) => {
                const env = envMap.get(k.environment_id);
                return (
                  <TableRow key={k.id}>
                    <TableCell className="font-medium">{k.name}</TableCell>
                    <TableCell>
                      <KindBadge kind={k.kind} />
                    </TableCell>
                    <TableCell>
                      {env ? (
                        <span className="inline-flex items-center gap-1.5 text-xs">
                          <span
                            className="h-2 w-2 rounded-full"
                            style={{ background: env.color || '#94a3b8' }}
                          />
                          {env.name}
                        </span>
                      ) : (
                        <span className="text-muted-foreground text-xs">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <ScopeChips scopes={k.scopes ?? []} />
                    </TableCell>
                    <TableCell>
                      <code className="font-mono text-xs">{maskedPrefix(k.prefix)}</code>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatRelative(k.created_at)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {k.last_used_at ? formatRelative(k.last_used_at) : 'never'}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" aria-label="Row actions">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {/*
                            `setTimeout(0)` defers the modal-opening state
                            update until after Radix's DropdownMenu finishes
                            its close transition. Without it, the menu's
                            pointer-events lock hasn't been released yet
                            when the Dialog mounts, leaving `<html>` with
                            `pointer-events: none` — which silently blocks
                            the eventual Save click and makes "Edit name &
                            scopes" appear to do nothing.
                          */}
                          <DropdownMenuItem onSelect={() => setTimeout(() => setEditing(k), 0)}>
                            <SlidersHorizontal className="h-4 w-4" />
                            Edit name & scopes
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setTimeout(() => setConfirmRotate(k), 0)}>
                            <RotateCw className="h-4 w-4" />
                            Rotate
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onSelect={() => setTimeout(() => setConfirmDelete(k), 0)}
                          >
                            <Trash2 className="h-4 w-4" />
                            Delete
                          </DropdownMenuItem>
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

      <CreateApiKeyDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectKey={projectKey}
        environments={envs.data?.items ?? []}
        onCreated={(plaintext, name) =>
          setRevealSecret({ secret: plaintext, title: `${name} created — copy it now` })
        }
      />

      <EditApiKeyDialog
        open={Boolean(editing)}
        onOpenChange={(open) => !open && setEditing(null)}
        projectKey={projectKey}
        apiKey={editing}
      />

      <RevealKeyOnce
        open={!!revealSecret}
        secret={revealSecret?.secret}
        title={revealSecret?.title}
        onClose={() => setRevealSecret(null)}
      />

      <AlertDialog open={!!confirmRotate} onOpenChange={(o) => !o && setConfirmRotate(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotate this API key?</AlertDialogTitle>
            <AlertDialogDescription>
              The current key &quot;{confirmRotate?.name}&quot; will be invalidated immediately.
              SDKs using it will fail until updated. The new plaintext is shown once.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmRotate && doRotate(confirmRotate)}>
              {rotate.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Rotate key'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke this API key?</AlertDialogTitle>
            <AlertDialogDescription>
              SDKs using &quot;{confirmDelete?.name}&quot; will start failing to fetch config
              within seconds. Issue a new key first if you need to rotate.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDelete && doDelete(confirmDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Revoke key'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
