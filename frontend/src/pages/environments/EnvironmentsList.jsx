import { useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import {
  DndContext,
  PointerSensor,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  verticalListSortingStrategy,
  arrayMove,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, Plus, Trash2, Layers, Inbox, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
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
  useEnvironments,
  useUpdateEnvironment,
  useDeleteEnvironment,
} from '@/lib/queries-admin';
import { toastError } from '@/lib/toast-error';
import { ErrorMessage } from '@/components/ErrorMessage';
import CreateEnvironmentDialog from './CreateEnvironmentDialog';

const SWATCH_COLORS = [
  '#3b82f6', '#0ea5e9', '#06b6d4', '#14b8a6',
  '#22c55e', '#f59e0b', '#ef4444', '#ec4899',
  '#a855f7', '#6366f1', '#94a3b8', '#475569',
];

function hexToHsl(hex) {
  if (!hex) return { h: 0, s: 0, l: 0 };
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let s = 0;
  let hh = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) hh = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) hh = (b - r) / d + 2;
    else hh = (r - g) / d + 4;
    hh /= 6;
  }
  return { h: Math.round(hh * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function ColorPicker({ value, onChange }) {
  const [{ h, s, l }, setHsl] = useState(() => hexToHsl(value || '#3b82f6'));
  function update(next) {
    const merged = { h, s, l, ...next };
    setHsl(merged);
    onChange(hslToHex(merged.h, merged.s, merged.l));
  }
  return (
    <div className="space-y-3 w-64">
      <div className="grid grid-cols-6 gap-1.5">
        {SWATCH_COLORS.map((swatch) => (
          <button
            key={swatch}
            type="button"
            onClick={() => {
              setHsl(hexToHsl(swatch));
              onChange(swatch);
            }}
            className="h-7 w-7 rounded-md border border-input"
            style={{ background: swatch }}
            aria-label={swatch}
          />
        ))}
      </div>
      <div className="space-y-2">
        <label className="text-xs text-muted-foreground">Hue {h}°</label>
        <input
          type="range"
          min={0}
          max={360}
          value={h}
          onChange={(e) => update({ h: Number(e.target.value) })}
          className="w-full"
        />
        <label className="text-xs text-muted-foreground">Saturation {s}%</label>
        <input
          type="range"
          min={0}
          max={100}
          value={s}
          onChange={(e) => update({ s: Number(e.target.value) })}
          className="w-full"
        />
        <label className="text-xs text-muted-foreground">Lightness {l}%</label>
        <input
          type="range"
          min={0}
          max={100}
          value={l}
          onChange={(e) => update({ l: Number(e.target.value) })}
          className="w-full"
        />
      </div>
      <div className="flex items-center gap-2">
        <span
          className="h-6 w-6 rounded-full border"
          style={{ background: hslToHex(h, s, l) }}
        />
        <code className="font-mono text-xs">{hslToHex(h, s, l)}</code>
      </div>
    </div>
  );
}

function EnvironmentCard({ env, projectKey }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: env.id });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };
  const update = useUpdateEnvironment(projectKey);
  const remove = useDeleteEnvironment(projectKey);
  const [name, setName] = useState(env.name);
  const [confirmDelete, setConfirmDelete] = useState(false);

  function commitName() {
    if (name && name !== env.name) {
      update.mutate(
        { id: env.id, name },
        {
          onError: (err) => toastError(err, { resource: 'environment', action: 'rename this environment' }),
          onSuccess: () => toast.success(`Renamed to ${name}.`),
        },
      );
    }
  }

  function commitColor(color) {
    update.mutate(
      { id: env.id, color },
      { onError: (err) => toastError(err, { resource: 'environment', action: 'update color' }) },
    );
  }

  function commitApproval(next) {
    update.mutate(
      { id: env.id, require_approval: next },
      { onError: (err) => toastError(err, { resource: 'environment', action: 'update approval setting' }) },
    );
  }

  function doDelete() {
    remove.mutate(
      { id: env.id },
      {
        onSuccess: () => {
          setConfirmDelete(false);
          toast.success(`Environment ${env.key} deleted.`);
        },
        onError: (err) => {
          setConfirmDelete(false);
          toastError(err, { resource: 'environment', action: 'delete this environment' });
        },
      },
    );
  }

  return (
    <Card ref={setNodeRef} style={style} className="p-4 flex items-center gap-3">
      <button
        type="button"
        className="cursor-grab text-muted-foreground hover:text-foreground"
        aria-label="Drag to reorder"
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="h-7 w-7 rounded-full border border-input shrink-0"
            style={{ background: env.color || '#94a3b8' }}
            aria-label={`Edit color (${env.color})`}
          />
        </PopoverTrigger>
        <PopoverContent className="w-auto p-3">
          <ColorPicker value={env.color} onChange={commitColor} />
        </PopoverContent>
      </Popover>
      <code className="font-mono text-xs px-2 py-1 rounded-md border bg-muted shrink-0">
        {env.key}
      </code>
      <Input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setName(env.name);
            e.currentTarget.blur();
          }
        }}
        className="flex-1"
        placeholder="Environment name"
      />
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-xs text-muted-foreground">Require approval</span>
        <Switch
          checked={!!env.require_approval}
          onCheckedChange={commitApproval}
        />
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setConfirmDelete(true)}
        aria-label="Delete environment"
      >
        <Trash2 className="h-4 w-4 text-destructive" />
      </Button>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete environment &quot;{env.name}&quot;?</AlertDialogTitle>
            <AlertDialogDescription>
              All per-flag overrides in this environment will be lost. SDKs using a key
              scoped to this environment will stop working. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={doDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
            >
              {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete environment'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

export default function EnvironmentsList() {
  const { projectKey } = useParams();
  const { data, isLoading, isError, error } = useEnvironments(projectKey);
  const [order, setOrder] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));

  const items = useMemo(() => {
    const list = data?.items ?? [];
    if (!order) return list;
    const map = new Map(list.map((e) => [e.id, e]));
    const ordered = order.map((id) => map.get(id)).filter(Boolean);
    list.forEach((e) => {
      if (!order.includes(e.id)) ordered.push(e);
    });
    return ordered;
  }, [data, order]);

  function onDragEnd(evt) {
    const { active, over } = evt;
    if (!over || active.id === over.id) return;
    const ids = items.map((e) => e.id);
    const oldIndex = ids.indexOf(active.id);
    const newIndex = ids.indexOf(over.id);
    setOrder(arrayMove(ids, oldIndex, newIndex));
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Layers className="h-5 w-5" />
          Environments
        </h1>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          New environment
        </Button>
      </header>

      {isLoading && (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="h-16 animate-pulse" />
          ))}
        </div>
      )}

      {isError && <ErrorMessage error={error} ctx={{ resource: 'environment' }} />}

      {!isLoading && !isError && items.length === 0 && (
        <Card className="p-12 flex flex-col items-center justify-center text-center">
          <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
          <h2 className="text-lg font-medium">No environments yet</h2>
          <p className="text-sm text-muted-foreground mb-4">
            Environments isolate flag rules across dev, staging, and prod.
          </p>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            New environment
          </Button>
        </Card>
      )}

      {!isLoading && items.length > 0 && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={items.map((e) => e.id)} strategy={verticalListSortingStrategy}>
            <div className="space-y-3">
              {items.map((env) => (
                <EnvironmentCard key={env.id} env={env} projectKey={projectKey} />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      )}

      <CreateEnvironmentDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        projectKey={projectKey}
      />
    </div>
  );
}
