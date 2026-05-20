import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Plus, Search, Inbox, Trash2, Users } from 'lucide-react';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ScrollArea } from '@/components/ui/scroll-area';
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

import { useSegments, useDeleteSegment } from '@/lib/queries';
import { toastError } from '@/lib/toast-error';
import CreateSegmentDialog from './CreateSegmentDialog';
import { cn } from '@/lib/utils';

dayjs.extend(relativeTime);

export default function SegmentsList() {
  const { projectKey } = useParams();
  const { data, isLoading } = useSegments(projectKey);
  const del = useDeleteSegment(projectKey);
  const [createOpen, setCreateOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [deleteId, setDeleteId] = useState(null);

  const items = useMemo(() => {
    const all = data?.items || [];
    if (!search) return all;
    return all.filter(
      (s) => s.key.includes(search.toLowerCase()) || s.name.toLowerCase().includes(search.toLowerCase()),
    );
  }, [data, search]);

  const empty = !isLoading && (data?.items || []).length === 0;

  if (empty) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold">Segments</h1>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> New segment
          </Button>
        </div>
        <Card className="p-10 flex flex-col items-center text-center bg-blue-50/50 dark:bg-blue-950/20 border-blue-100 dark:border-blue-900">
          <Inbox className="h-12 w-12 text-muted-foreground mb-4" />
          <h2 className="text-lg font-semibold">No segments yet</h2>
          <p className="text-sm text-muted-foreground mt-1 max-w-sm">
            Segments are reusable groups of users you can target from any flag.
          </p>
          <Button className="mt-4" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4 mr-1" /> New segment
          </Button>
        </Card>
        <CreateSegmentDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          projectKey={projectKey}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Segments</h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4 mr-1" /> New segment
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-4">
        <Card className="flex flex-col">
          <div className="p-3 border-b">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search…"
                className="pl-8 h-8"
              />
            </div>
          </div>
          <ScrollArea className="h-[600px]">
            {isLoading
              ? Array.from({ length: 5 }).map((_, i) => (
                  <Skeleton key={i} className="h-10 m-2" />
                ))
              : items.map((s) => (
                  <Link
                    key={s.id}
                    to={`/projects/${projectKey}/segments/${s.key}`}
                    className={cn(
                      'flex items-center justify-between gap-2 px-3 py-2 hover:bg-muted/50 group border-b last:border-b-0',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{s.name}</div>
                      <div className="text-xs text-muted-foreground font-mono truncate">
                        {s.key}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive p-1"
                      onClick={(e) => {
                        e.preventDefault();
                        setDeleteId(s);
                      }}
                      aria-label="Delete segment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </Link>
                ))}
            {!isLoading && items.length === 0 && (
              <div className="p-4 text-sm text-muted-foreground">No segments match.</div>
            )}
          </ScrollArea>
        </Card>

        <Card className="hidden lg:flex p-12 items-center justify-center text-center">
          <div className="space-y-2">
            <Users className="h-10 w-10 text-muted-foreground mx-auto" />
            <h3 className="text-base font-semibold">Pick a segment to edit</h3>
            <p className="text-sm text-muted-foreground max-w-sm">
              Choose a segment from the left to view and edit its conditions, or create a new one.
            </p>
          </div>
        </Card>
      </div>

      <CreateSegmentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectKey={projectKey}
      />

      <AlertDialog open={Boolean(deleteId)} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this segment?</AlertDialogTitle>
            <AlertDialogDescription>
              Targeting rules referencing this segment will evaluate to false. This can&apos;t be
              undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() =>
                deleteId &&
                del.mutate(
                  { segmentId: deleteId.id },
                  {
                    onSuccess: () => {
                      toast.success(`${deleteId.key} deleted.`);
                      setDeleteId(null);
                    },
                    onError: (err) => {
                      toastError(err, { resource: 'segment', action: 'delete this segment' });
                      setDeleteId(null);
                    },
                  },
                )
              }
            >
              Delete segment
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
