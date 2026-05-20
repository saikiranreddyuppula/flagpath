import { useRef, useCallback, useMemo } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const COMMON_BUCKET_KEYS = ['userId', 'email', 'orgId', 'sessionId'];

const SEGMENT_COLORS = [
  'bg-chart-1',
  'bg-chart-2',
  'bg-chart-3',
  'bg-chart-4',
  'bg-chart-5',
];

function evenWeights(variantKeys) {
  if (!variantKeys.length) return {};
  const base = Math.floor(100 / variantKeys.length);
  const remainder = 100 - base * variantKeys.length;
  const w = {};
  variantKeys.forEach((k, i) => {
    w[k] = base + (i < remainder ? 1 : 0);
  });
  return w;
}

function sumWeights(weights) {
  return Object.values(weights).reduce((a, b) => a + (Number(b) || 0), 0);
}

export default function RolloutWidget({ variants = {}, value, onChange, className }) {
  const variantKeys = Object.keys(variants);
  const mode = value?.type === 'weighted' ? 'weighted' : 'single';

  const switchMode = (m) => {
    if (m === 'single') {
      onChange({ type: 'single', variant: value?.variant || variantKeys[0] || '' });
    } else {
      onChange({
        type: 'weighted',
        weights: evenWeights(variantKeys),
        bucketBy: value?.bucketBy || 'userId',
      });
    }
  };

  return (
    <div className={cn('space-y-3', className)}>
      <RadioGroup
        value={mode}
        onValueChange={switchMode}
        className="flex gap-6"
      >
        <div className="flex items-center gap-2">
          <RadioGroupItem id="rollout-single" value="single" />
          <Label htmlFor="rollout-single" className="cursor-pointer">
            Serve a single variant
          </Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem id="rollout-weighted" value="weighted" />
          <Label htmlFor="rollout-weighted" className="cursor-pointer">
            Percentage rollout
          </Label>
        </div>
      </RadioGroup>

      {mode === 'single' ? (
        <SingleVariantPicker variantKeys={variantKeys} value={value} onChange={onChange} />
      ) : (
        <WeightedRollout variantKeys={variantKeys} value={value} onChange={onChange} />
      )}
    </div>
  );
}

function SingleVariantPicker({ variantKeys, value, onChange }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-muted-foreground">Serve</span>
      <Select
        value={value?.variant || ''}
        onValueChange={(v) => onChange({ type: 'single', variant: v })}
      >
        <SelectTrigger className="w-44">
          <SelectValue placeholder="Pick variant" />
        </SelectTrigger>
        <SelectContent>
          {variantKeys.map((k) => (
            <SelectItem key={k} value={k} className="font-mono">
              {k}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function WeightedRollout({ variantKeys, value, onChange }) {
  const weights = useMemo(() => value?.weights || {}, [value?.weights]);
  const barRef = useRef(null);
  const total = sumWeights(weights);

  const updateWeight = (key, raw) => {
    const next = Math.max(0, Math.min(100, Number(raw) || 0));
    const others = variantKeys.filter((k) => k !== key);
    const remaining = 100 - next;
    const otherTotal = others.reduce((a, k) => a + (Number(weights[k]) || 0), 0) || 1;
    const newWeights = { [key]: next };
    let assigned = next;
    others.forEach((k, i) => {
      const share =
        i === others.length - 1
          ? 100 - assigned
          : Math.round(((Number(weights[k]) || 0) / otherTotal) * remaining);
      newWeights[k] = Math.max(0, share);
      assigned += newWeights[k];
    });
    onChange({ type: 'weighted', weights: newWeights, bucketBy: value?.bucketBy || 'userId' });
  };

  const reset = () => {
    onChange({
      type: 'weighted',
      weights: evenWeights(variantKeys),
      bucketBy: value?.bucketBy || 'userId',
    });
  };

  const handleDrag = useCallback(
    (idx, startEvent) => {
      startEvent.preventDefault();
      const bar = barRef.current;
      if (!bar) return;
      const leftKey = variantKeys[idx];
      const rightKey = variantKeys[idx + 1];
      if (!leftKey || !rightKey) return;
      const startX = startEvent.clientX;
      const rect = bar.getBoundingClientRect();
      const startLeft = Number(weights[leftKey]) || 0;
      const startRight = Number(weights[rightKey]) || 0;
      const sum = startLeft + startRight;

      const onMove = (e) => {
        const dx = e.clientX - startX;
        const deltaPct = (dx / rect.width) * 100;
        const snap = e.shiftKey ? 0.1 : 1;
        let newLeft = Math.round((startLeft + deltaPct) / snap) * snap;
        newLeft = Math.max(0, Math.min(sum, newLeft));
        const newRight = sum - newLeft;
        const next = { ...weights, [leftKey]: newLeft, [rightKey]: newRight };
        onChange({
          type: 'weighted',
          weights: next,
          bucketBy: value?.bucketBy || 'userId',
        });
      };
      const onUp = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    },
    [variantKeys, weights, onChange, value?.bucketBy],
  );

  return (
    <div className="space-y-3">
      <div
        ref={barRef}
        className="relative h-10 rounded-md overflow-hidden border bg-muted flex select-none"
      >
        {variantKeys.map((k, i) => {
          const pct = Number(weights[k]) || 0;
          return (
            <div
              key={k}
              className={cn(
                'flex items-center justify-center text-xs font-medium text-white',
                SEGMENT_COLORS[i % SEGMENT_COLORS.length],
              )}
              style={{ width: `${pct}%` }}
              title={`${k}: ${pct}%`}
            >
              {pct >= 8 && (
                <span className="font-mono whitespace-nowrap px-2 truncate">
                  {k} {pct}%
                </span>
              )}
            </div>
          );
        })}
        {variantKeys.slice(0, -1).map((_, idx) => {
          const left = variantKeys
            .slice(0, idx + 1)
            .reduce((a, k) => a + (Number(weights[k]) || 0), 0);
          return (
            <div
              key={`handle-${idx}`}
              role="slider"
              aria-label="Drag to adjust weights"
              className="absolute top-0 bottom-0 w-1.5 -ml-0.5 bg-background/80 border-x cursor-col-resize hover:bg-background"
              style={{ left: `${left}%` }}
              onPointerDown={(e) => handleDrag(idx, e)}
            />
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3 items-end">
        {variantKeys.map((k) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={`weight-${k}`} className="text-xs font-mono">
              {k}
            </Label>
            <div className="flex items-center gap-1">
              <Input
                id={`weight-${k}`}
                type="number"
                min={0}
                max={100}
                step={1}
                value={Number(weights[k]) || 0}
                onChange={(e) => updateWeight(k, e.target.value)}
                className="w-20"
              />
              <span className="text-sm text-muted-foreground">%</span>
            </div>
          </div>
        ))}
        <Button type="button" variant="ghost" size="sm" onClick={reset}>
          Reset to even
        </Button>
      </div>

      {total !== 100 && (
        <div className="text-xs text-destructive">Weights must total 100 (currently {total}).</div>
      )}

      <BucketByPicker
        value={value?.bucketBy || 'userId'}
        onChange={(b) =>
          onChange({ type: 'weighted', weights: value?.weights || {}, bucketBy: b })
        }
      />
    </div>
  );
}

function BucketByPicker({ value, onChange }) {
  const isCommon = COMMON_BUCKET_KEYS.includes(value);
  return (
    <div className="flex items-center gap-2">
      <Label className="text-sm">Bucket by</Label>
      <Select
        value={isCommon ? value : '__custom__'}
        onValueChange={(v) => {
          if (v === '__custom__') onChange('');
          else onChange(v);
        }}
      >
        <SelectTrigger className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {COMMON_BUCKET_KEYS.map((k) => (
            <SelectItem key={k} value={k} className="font-mono">
              {k}
            </SelectItem>
          ))}
          <SelectItem value="__custom__">Custom…</SelectItem>
        </SelectContent>
      </Select>
      {!isCommon && (
        <Input
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="attribute name"
          className="w-40 font-mono text-sm"
        />
      )}
    </div>
  );
}
