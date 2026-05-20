import { useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Plus,
  MoreHorizontal,
  Webhook as WebhookIcon,
  Inbox,
  Loader2,
  Trash2,
  Send,
  Pencil,
  ListOrdered,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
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
  useWebhooks,
  useUpdateWebhook,
  useDeleteWebhook,
  useTestWebhook,
} from '@/lib/queries-admin';
import { toastError } from '@/lib/toast-error';
import { ErrorMessage } from '@/components/ErrorMessage';
import { formatRelative } from '@/lib/utils';
import CreateWebhookDialog from './CreateWebhookDialog';
import WebhookDeliveriesDrawer from './WebhookDeliveriesDrawer';

function StatusBadge({ webhook }) {
  if (webhook.last_error) return <Badge variant="destructive">failed</Badge>;
  if (webhook.last_delivered_at) return <Badge variant="default">success</Badge>;
  return <Badge variant="outline">none</Badge>;
}

export default function WebhooksList() {
  const { projectKey } = useParams();
  const { data, isLoading, isError, error } = useWebhooks(projectKey);
  const update = useUpdateWebhook(projectKey);
  const remove = useDeleteWebhook(projectKey);
  const test = useTestWebhook();

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [deliveriesFor, setDeliveriesFor] = useState(null);

  const items = data?.items ?? [];

  function toggleEnabled(w, next) {
    update.mutate(
      { id: w.id, enabled: next },
      {
        onError: (err) => toastError(err, { resource: 'webhook', action: 'update this webhook' }),
        onSuccess: () => toast.success(next ? 'Webhook enabled.' : 'Webhook disabled.'),
      },
    );
  }

  function doTest(w) {
    test.mutate(
      { id: w.id },
      {
        onSuccess: () => toast.success('Test delivery sent.'),
        onError: (err) => toastError(err, { resource: 'webhook', action: 'send a test delivery' }),
      },
    );
  }

  function doDelete(w) {
    remove.mutate(
      { id: w.id },
      {
        onSuccess: () => {
          setConfirmDelete(null);
          toast.success('Webhook deleted.');
        },
        onError: (err) => {
          setConfirmDelete(null);
          toastError(err, { resource: 'webhook', action: 'delete this webhook' });
        },
      },
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <WebhookIcon className="h-5 w-5" />
          Webhooks
        </h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New webhook
        </Button>
      </header>

      {isError && <ErrorMessage error={error} ctx={{ resource: 'webhook' }} />}

      {!isError && !isLoading && items.length === 0 && (
        <Card className="p-12 flex flex-col items-center justify-center text-center">
          <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
          <h2 className="text-lg font-medium">No webhooks yet</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Webhooks notify external systems when flags change.
          </p>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New webhook
          </Button>
        </Card>
      )}

      {(isLoading || items.length > 0) && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>URL</TableHead>
                <TableHead>Events</TableHead>
                <TableHead>Enabled</TableHead>
                <TableHead>Last delivery</TableHead>
                <TableHead className="w-12"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                [0, 1, 2].map((i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={5}>
                      <div className="h-6 animate-pulse rounded bg-muted" />
                    </TableCell>
                  </TableRow>
                ))}
              {items.map((w) => (
                <TableRow key={w.id}>
                  <TableCell>
                    <code className="font-mono text-xs">{w.url}</code>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {(w.events ?? []).slice(0, 3).map((evt) => (
                        <Badge key={evt} variant="secondary" className="font-mono text-[10px]">
                          {evt}
                        </Badge>
                      ))}
                      {(w.events?.length ?? 0) > 3 && (
                        <Badge variant="outline" className="text-[10px]">
                          +{w.events.length - 3}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={!!w.enabled}
                      onCheckedChange={(next) => toggleEnabled(w, next)}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <StatusBadge webhook={w} />
                      <span className="text-xs text-muted-foreground">
                        {w.last_delivered_at ? formatRelative(w.last_delivered_at) : 'never'}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" aria-label="Row actions">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => doTest(w)}>
                          <Send className="h-4 w-4" />
                          Test
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setEditing(w)}>
                          <Pencil className="h-4 w-4" />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => setDeliveriesFor(w)}>
                          <ListOrdered className="h-4 w-4" />
                          Deliveries
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-destructive focus:text-destructive"
                          onSelect={() => setConfirmDelete(w)}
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

      <CreateWebhookDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectKey={projectKey}
      />

      <CreateWebhookDialog
        open={!!editing}
        onOpenChange={(o) => !o && setEditing(null)}
        projectKey={projectKey}
        existing={editing}
      />

      <WebhookDeliveriesDrawer
        webhook={deliveriesFor}
        onClose={() => setDeliveriesFor(null)}
      />

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this webhook?</AlertDialogTitle>
            <AlertDialogDescription>
              No more events will be delivered to {confirmDelete?.url}. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => confirmDelete && doDelete(confirmDelete)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete webhook'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
