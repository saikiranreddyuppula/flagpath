import { useState } from 'react';
import { GripVertical, Trash2, Pencil, Check } from 'lucide-react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import ConditionsBuilder from './ConditionsBuilder';
import RolloutWidget from './RolloutWidget';
import { cn } from '@/lib/utils';

export default function RuleEditor({
  rule,
  onChange,
  onDelete,
  variants,
  availableSegments,
  index,
}) {
  const sortable = useSortable({ id: rule.id });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = sortable;
  const [editingDesc, setEditingDesc] = useState(false);

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
  };

  const updateConditions = (conditions) => onChange({ ...rule, conditions });
  const updateDescription = (description) => onChange({ ...rule, description });
  const updateRollout = (next) => {
    if (next.type === 'single') {
      onChange({ ...rule, rollout: { variant: next.variant } });
    } else {
      onChange({
        ...rule,
        rollout: { weights: next.weights || {}, bucketBy: next.bucketBy || 'userId' },
      });
    }
  };

  const rolloutValue = rule.rollout?.weights
    ? {
        type: 'weighted',
        weights: rule.rollout.weights,
        bucketBy: rule.rollout.bucketBy || 'userId',
      }
    : { type: 'single', variant: rule.rollout?.variant || '' };

  return (
    <Card
      ref={setNodeRef}
      style={style}
      className={cn(
        'p-5 space-y-4',
        isDragging && 'ring-2 ring-primary',
      )}
    >
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Drag to reorder"
          className="cursor-grab active:cursor-grabbing text-muted-foreground hover:text-foreground"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-5 w-5" />
        </button>
        <span className="text-xs uppercase tracking-wide text-muted-foreground">
          Rule {index + 1}
        </span>
        {editingDesc ? (
          <div className="flex-1 flex items-center gap-1">
            <Input
              autoFocus
              value={rule.description || ''}
              onChange={(e) => updateDescription(e.target.value)}
              onBlur={() => setEditingDesc(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setEditingDesc(false);
              }}
              placeholder="Describe this rule"
            />
            <Button size="icon" variant="ghost" onClick={() => setEditingDesc(false)}>
              <Check className="h-4 w-4" />
            </Button>
          </div>
        ) : (
          <button
            type="button"
            className="flex-1 text-left hover:bg-muted/50 rounded px-2 py-1 -mx-1 text-sm font-medium flex items-center gap-2 group"
            onClick={() => setEditingDesc(true)}
          >
            <span className={cn(!rule.description && 'text-muted-foreground italic')}>
              {rule.description || 'Untitled rule'}
            </span>
            <Pencil className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100" />
          </button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onDelete}
          aria-label="Delete rule"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>

      <div className="space-y-3">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">If</div>
        <ConditionsBuilder
          value={rule.conditions || []}
          onChange={updateConditions}
          availableSegments={availableSegments}
        />
      </div>

      <Separator />

      <div className="space-y-3">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">Then</div>
        <RolloutWidget variants={variants || {}} value={rolloutValue} onChange={updateRollout} />
      </div>
    </Card>
  );
}
