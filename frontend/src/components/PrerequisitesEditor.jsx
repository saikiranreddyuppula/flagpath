import { Plus, Trash2 } from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Button } from '@/components/ui/button';

export default function PrerequisitesEditor({
  value = [],
  onChange,
  availableFlags = [],
  currentFlagKey,
}) {
  const flagsByKey = Object.fromEntries(
    availableFlags.filter((f) => f.key !== currentFlagKey).map((f) => [f.key, f]),
  );

  const update = (idx, next) => {
    const copy = [...value];
    copy[idx] = next;
    onChange(copy);
  };

  const remove = (idx) => onChange(value.filter((_, i) => i !== idx));

  const add = () => {
    const firstFlag = Object.values(flagsByKey)[0];
    if (!firstFlag) return;
    const firstVariant = Object.keys(firstFlag.variants || {})[0];
    onChange([...value, { flag_key: firstFlag.key, variant: firstVariant }]);
  };

  return (
    <div className="space-y-2">
      {value.length === 0 && (
        <p className="text-sm text-muted-foreground italic">No prerequisites.</p>
      )}
      {value.map((p, idx) => {
        const flag = flagsByKey[p.flag_key];
        const variantKeys = flag ? Object.keys(flag.variants || {}) : [];
        return (
          <div key={idx} className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">When flag</span>
            <Select
              value={p.flag_key}
              onValueChange={(k) => {
                const f = flagsByKey[k];
                const v = Object.keys(f?.variants || {})[0];
                update(idx, { flag_key: k, variant: v });
              }}
            >
              <SelectTrigger className="w-44 font-mono text-sm">
                <SelectValue placeholder="Pick flag" />
              </SelectTrigger>
              <SelectContent>
                {Object.values(flagsByKey).map((f) => (
                  <SelectItem key={f.key} value={f.key} className="font-mono">
                    {f.key}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-xs text-muted-foreground">serves</span>
            <Select
              value={p.variant}
              onValueChange={(v) => update(idx, { ...p, variant: v })}
            >
              <SelectTrigger className="w-32 font-mono text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {variantKeys.map((v) => (
                  <SelectItem key={v} value={v} className="font-mono">
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => remove(idx)}
              aria-label="Remove prerequisite"
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={add}
        disabled={Object.keys(flagsByKey).length === 0}
      >
        <Plus className="h-4 w-4 mr-1" />
        Add prerequisite
      </Button>
    </div>
  );
}
