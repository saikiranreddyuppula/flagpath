import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Trash2, Beaker } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import {
  useExperimentGroup,
  useFlags,
  useBindExperimentFlag,
  useUnbindExperimentFlag,
  usePatchExperimentGroup,
} from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

export default function ExperimentEdit() {
  const { projectKey, groupId } = useParams();
  const { data: group, isLoading } = useExperimentGroup(groupId);
  const { data: flagsData } = useFlags(projectKey);
  const bind = useBindExperimentFlag();
  const unbind = useUnbindExperimentFlag();
  const patch = usePatchExperimentGroup(projectKey);

  const flags = useMemo(() => flagsData?.items || [], [flagsData]);
  const flagMap = useMemo(
    () => Object.fromEntries(flags.map((f) => [f.id, f])),
    [flags],
  );

  if (isLoading || !group) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  const bindings = group.flags || [];
  const total = bindings.reduce(
    (acc, b) => acc + Math.max(0, b.slice_end - b.slice_start),
    0,
  );
  const totalPct = (total / 10000) * 100;

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to={`/projects/${projectKey}/experiments`}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Experiments
          </Link>
        </Button>
        <h1 className="text-2xl font-semibold flex items-center gap-2">
          <Beaker className="h-5 w-5 text-blue-600" /> {group.name}
        </h1>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" className="font-mono text-xs">
            {group.key}
          </Badge>
          <Badge variant="secondary" className="text-xs">
            {group.traffic_percent}% traffic
          </Badge>
          <Badge variant="outline" className="text-xs">
            {totalPct.toFixed(1)}% slice usage
          </Badge>
        </div>
        {group.description && (
          <p className="text-sm text-muted-foreground max-w-prose">{group.description}</p>
        )}
      </div>

      <Card className="p-4 space-y-3">
        <h2 className="font-semibold">Settings</h2>
        <GroupSettings
          group={group}
          onSave={(body) =>
            patch.mutate(
              { id: group.id, ...body },
              {
                onSuccess: () => toast.success('Group updated.'),
                onError: (err) =>
                  toastError(err, { resource: 'experiment group', action: 'update' }),
              },
            )
          }
        />
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">Flag bindings</h2>
        </div>
        <p className="text-sm text-muted-foreground">
          Slice range is 0–10000 (basis points of bucket space). Slices must not overlap.
        </p>

        {bindings.length === 0 && (
          <div className="text-sm text-muted-foreground py-4">No flags bound yet.</div>
        )}

        {bindings.map((b) => (
          <div
            key={b.flag_id}
            className="flex items-center gap-3 p-2 border rounded"
          >
            <div className="flex-1 min-w-0">
              <div className="font-medium text-sm truncate">
                {flagMap[b.flag_id]?.name || b.flag_id}
              </div>
              <div className="text-xs text-muted-foreground font-mono">
                {flagMap[b.flag_id]?.key || b.flag_id}
              </div>
            </div>
            <Badge variant="outline" className="font-mono">
              {b.slice_start}–{b.slice_end}
            </Badge>
            {b.variant && (
              <Badge variant="secondary" className="font-mono text-xs">
                force {b.variant}
              </Badge>
            )}
            <button
              type="button"
              onClick={() =>
                unbind.mutate(
                  { groupId: group.id, flagId: b.flag_id },
                  {
                    onSuccess: () => toast.success('Flag unbound.'),
                    onError: (err) =>
                      toastError(err, {
                        resource: 'experiment group flag',
                        action: 'unbind',
                      }),
                  },
                )
              }
              className="text-muted-foreground hover:text-destructive p-1"
              aria-label="Unbind flag"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}

        <AddBindingForm
          flags={flags.filter(
            (f) => !bindings.some((b) => b.flag_id === f.id),
          )}
          onAdd={(body) =>
            bind.mutate(
              { groupId: group.id, ...body },
              {
                onSuccess: () => toast.success('Flag bound to group.'),
                onError: (err) =>
                  toastError(err, {
                    resource: 'experiment group flag',
                    action: 'bind',
                  }),
              },
            )
          }
        />
      </Card>
    </div>
  );
}

function GroupSettings({ group, onSave }) {
  const [name, setName] = useState(group.name);
  const [desc, setDesc] = useState(group.description || '');
  const [traffic, setTraffic] = useState(group.traffic_percent);

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <Label>Name</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <Label>Description</Label>
          <Input value={desc} onChange={(e) => setDesc(e.target.value)} />
        </div>
        <div>
          <Label>Traffic percent</Label>
          <Input
            type="number"
            min="0"
            max="100"
            value={traffic}
            onChange={(e) => setTraffic(Number(e.target.value) || 0)}
          />
        </div>
      </div>
      <Button
        size="sm"
        onClick={() =>
          onSave({
            name,
            description: desc || null,
            traffic_percent: traffic,
          })
        }
      >
        Save
      </Button>
    </div>
  );
}

function AddBindingForm({ flags, onAdd }) {
  const [flagId, setFlagId] = useState('');
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(5000);
  const [variant, setVariant] = useState('');

  return (
    <div className="border-t pt-3 grid grid-cols-1 md:grid-cols-[1fr_140px_140px_140px_auto] gap-2 items-end">
      <div>
        <Label>Flag</Label>
        <Select value={flagId} onValueChange={setFlagId}>
          <SelectTrigger>
            <SelectValue placeholder="Pick a flag…" />
          </SelectTrigger>
          <SelectContent>
            {flags.map((f) => (
              <SelectItem key={f.id} value={f.id}>
                {f.name} <span className="text-muted-foreground ml-1">({f.key})</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label>Slice start</Label>
        <Input
          type="number"
          min="0"
          max="10000"
          value={start}
          onChange={(e) => setStart(Number(e.target.value) || 0)}
        />
      </div>
      <div>
        <Label>Slice end</Label>
        <Input
          type="number"
          min="0"
          max="10000"
          value={end}
          onChange={(e) => setEnd(Number(e.target.value) || 0)}
        />
      </div>
      <div>
        <Label>Force variant (optional)</Label>
        <Input
          placeholder=""
          value={variant}
          onChange={(e) => setVariant(e.target.value)}
        />
      </div>
      <Button
        disabled={!flagId || start >= end}
        onClick={() => {
          onAdd({
            flag_id: flagId,
            slice_start: start,
            slice_end: end,
            variant: variant || undefined,
          });
          setFlagId('');
          setVariant('');
        }}
      >
        <Plus className="h-4 w-4 mr-1" /> Bind
      </Button>
    </div>
  );
}
