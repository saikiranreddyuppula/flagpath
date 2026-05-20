import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Plus, Beaker, Inbox, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  useExperimentGroups,
  useCreateExperimentGroup,
  useDeleteExperimentGroup,
} from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

export default function ExperimentsList() {
  const { projectKey } = useParams();
  const { data, isLoading } = useExperimentGroups(projectKey);
  const create = useCreateExperimentGroup(projectKey);
  const del = useDeleteExperimentGroup(projectKey);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">Experiments</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Group flags into mutex experiment groups so a user never sees two competing
            variants at once.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 mr-1" /> New experiment group
        </Button>
      </div>

      {isLoading && (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-16" />
          ))}
        </div>
      )}

      {!isLoading && items.length === 0 && (
        <Card className="p-10 flex flex-col items-center text-center bg-blue-50/50 dark:bg-blue-950/20 border-blue-100 dark:border-blue-900">
          <Inbox className="h-12 w-12 text-muted-foreground mb-4" />
          <h2 className="text-lg font-semibold">No experiment groups yet</h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            Create a group, then bind flags to slice ranges within it. Slices are mutually
            exclusive — a context falls into at most one flag&apos;s slice.
          </p>
          <Button className="mt-4" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> New experiment group
          </Button>
        </Card>
      )}

      {!isLoading && items.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((g) => (
            <Card key={g.id} className="p-4 hover:bg-muted/30">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link
                    to={`/projects/${projectKey}/experiments/${g.id}`}
                    className="flex items-center gap-2 font-semibold hover:underline"
                  >
                    <Beaker className="h-4 w-4 text-blue-600" />
                    {g.name}
                  </Link>
                  <div className="text-xs text-muted-foreground font-mono mt-0.5">{g.key}</div>
                  {g.description && (
                    <p className="text-sm text-muted-foreground mt-1.5 line-clamp-2">
                      {g.description}
                    </p>
                  )}
                  <div className="flex items-center gap-2 mt-2">
                    <Badge variant="secondary" className="text-xs">
                      {g.flags?.length || 0} flag{(g.flags?.length || 0) === 1 ? '' : 's'}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {g.traffic_percent}% traffic
                    </Badge>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(g)}
                  className="text-muted-foreground hover:text-destructive p-1"
                  aria-label="Delete group"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <CreateGroupDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onSubmit={(body) =>
          create.mutate(body, {
            onSuccess: () => {
              toast.success('Experiment group created.');
              setCreateOpen(false);
            },
            onError: (err) =>
              toastError(err, { resource: 'experiment group', action: 'create' }),
          })
        }
        isPending={create.isPending}
      />

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete experiment group?</AlertDialogTitle>
            <AlertDialogDescription>
              All flag bindings inside this group are removed. The flags themselves stay.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() =>
                deleteTarget &&
                del.mutate(
                  { id: deleteTarget.id },
                  {
                    onSuccess: () => {
                      toast.success(`${deleteTarget.key} deleted.`);
                      setDeleteTarget(null);
                    },
                    onError: (err) => {
                      toastError(err, { resource: 'experiment group', action: 'delete' });
                      setDeleteTarget(null);
                    },
                  },
                )
              }
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function CreateGroupDialog({ open, onOpenChange, onSubmit, isPending }) {
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [trafficPercent, setTrafficPercent] = useState(100);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New experiment group</DialogTitle>
          <DialogDescription>
            Flags inside the group share a single bucketing slice.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="key">Key</Label>
            <Input
              id="key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="checkout-experiments"
              className="font-mono"
            />
          </div>
          <div>
            <Label htmlFor="name">Name</Label>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="desc">Description (optional)</Label>
            <Textarea
              id="desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
            />
          </div>
          <div>
            <Label htmlFor="traffic">Traffic percent</Label>
            <Input
              id="traffic"
              type="number"
              min="0"
              max="100"
              value={trafficPercent}
              onChange={(e) => setTrafficPercent(Number(e.target.value) || 0)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!key || !name || isPending}
            onClick={() =>
              onSubmit({
                key,
                name,
                description: description || undefined,
                traffic_percent: trafficPercent,
              })
            }
          >
            Create
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
