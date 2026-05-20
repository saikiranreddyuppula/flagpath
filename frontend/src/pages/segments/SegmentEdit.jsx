import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Plus, Search, ArrowLeft, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Separator } from '@/components/ui/separator';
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

import ConditionsBuilder from '@/components/ConditionsBuilder';
import CreateSegmentDialog from './CreateSegmentDialog';

import { useSegments, usePatchSegment, useDeleteSegment } from '@/lib/queries';
import { toastError } from '@/lib/toast-error';
import { ErrorMessage } from '@/components/ErrorMessage';
import { cn } from '@/lib/utils';

export default function SegmentEdit() {
  const { projectKey, segmentKey } = useParams();
  const navigate = useNavigate();
  const { data, isLoading, error } = useSegments(projectKey);
  const patch = usePatchSegment(projectKey);
  const del = useDeleteSegment(projectKey);

  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const all = useMemo(() => data?.items || [], [data]);
  const segment = useMemo(() => all.find((s) => s.key === segmentKey), [all, segmentKey]);

  const filtered = useMemo(() => {
    if (!search) return all;
    return all.filter(
      (s) =>
        s.key.includes(search.toLowerCase()) ||
        (s.name || '').toLowerCase().includes(search.toLowerCase()),
    );
  }, [all, search]);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [conditions, setConditions] = useState([]);

  useEffect(() => {
    if (segment) {
      setName(segment.name || '');
      setDescription(segment.description || '');
      setConditions(segment.conditions || []);
    }
  }, [segment]);

  const dirty =
    segment &&
    (name !== (segment.name || '') ||
      description !== (segment.description || '') ||
      JSON.stringify(conditions) !== JSON.stringify(segment.conditions || []));

  const submit = async () => {
    if (!segment) return;
    try {
      await patch.mutateAsync({
        segmentId: segment.id,
        name,
        description,
        conditions,
      });
      toast.success(`Saved ${segment.key}.`);
    } catch (e) {
      toastError(e, { resource: 'segment', action: 'save segment' });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="space-y-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/projects/${projectKey}/segments`)}
            className="-ml-2"
          >
            <ArrowLeft className="h-4 w-4 mr-1" /> Segments
          </Button>
          <h1 className="text-2xl font-semibold">Segments</h1>
        </div>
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
              : filtered.map((s) => (
                  <Link
                    key={s.id}
                    to={`/projects/${projectKey}/segments/${s.key}`}
                    className={cn(
                      'flex items-center px-3 py-2 hover:bg-muted/50 border-b last:border-b-0',
                      s.key === segmentKey && 'bg-muted',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate">{s.name}</div>
                      <div className="text-xs text-muted-foreground font-mono truncate">
                        {s.key}
                      </div>
                    </div>
                  </Link>
                ))}
          </ScrollArea>
        </Card>

        <Card className="p-5 space-y-4">
          {error && <ErrorMessage error={error} ctx={{ resource: 'segment' }} />}
          {!segment ? (
            <p className="text-sm text-muted-foreground">Segment not found.</p>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold">{segment.name}</h2>
                  <p className="text-xs text-muted-foreground font-mono">{segment.key}</p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDeleteConfirm(true)}
                  >
                    <Trash2 className="h-4 w-4 mr-1" /> Delete
                  </Button>
                </div>
              </div>

              <Separator />

              <div className="space-y-2">
                <Label htmlFor="seg-edit-name">Name</Label>
                <Input
                  id="seg-edit-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="seg-edit-desc">Description</Label>
                <Textarea
                  id="seg-edit-desc"
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>

              <Separator />

              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Conditions</h3>
                <p className="text-xs text-muted-foreground">
                  Users matching ALL conditions are part of this segment.
                </p>
                <ConditionsBuilder
                  value={conditions}
                  onChange={setConditions}
                  emptyLabel="No conditions — this segment matches every user."
                />
              </div>

              {dirty && (
                <div className="flex justify-end gap-2 pt-2 sticky bottom-0 bg-background pt-3 border-t">
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setName(segment.name || '');
                      setDescription(segment.description || '');
                      setConditions(segment.conditions || []);
                    }}
                    disabled={patch.isPending}
                  >
                    Discard
                  </Button>
                  <Button onClick={submit} disabled={patch.isPending}>
                    {patch.isPending ? 'Saving…' : 'Save segment'}
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>
      </div>

      <CreateSegmentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectKey={projectKey}
      />

      <AlertDialog open={deleteConfirm} onOpenChange={setDeleteConfirm}>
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
                segment &&
                del.mutate(
                  { segmentId: segment.id },
                  {
                    onSuccess: () => {
                      toast.success(`${segment.key} deleted.`);
                      navigate(`/projects/${projectKey}/segments`);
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
