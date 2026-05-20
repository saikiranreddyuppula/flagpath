import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { TrendingUp } from 'lucide-react';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useCreateAutoGraduate } from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

/**
 * Small additive section. Renders a form to schedule an auto-graduating
 * rollout for one rule on the active environment. Stays self-contained so
 * the surrounding FlagDetail page doesn't have to be refactored.
 */
export default function AutoGraduateSection({ flag, environment }) {
  const variantKeys = useMemo(() => Object.keys(flag?.variants || {}), [flag]);
  const create = useCreateAutoGraduate();
  const [ruleId, setRuleId] = useState('');
  const [targets, setTargets] = useState(() =>
    Object.fromEntries(variantKeys.map((v) => [v, 0])),
  );
  const [stepPct, setStepPct] = useState(25);
  const [stepMinutes, setStepMinutes] = useState(60);

  const rules =
    (flag?.states?.[environment?.key]?.rules) ||
    (Array.isArray(flag?.rules) ? flag.rules : []) ||
    [];
  const ruleIds = rules.map((r) => r.id).filter(Boolean);

  if (!flag || !environment) return null;

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-blue-600" />
        <h2 className="font-semibold">Auto-graduating rollout</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        Schedules a series of weight bumps that move this rule&apos;s variant rollout toward the
        target weights in steps. Useful for 0% -&gt; 25% -&gt; 50% -&gt; 100% progressions.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <Label>Rule</Label>
          {ruleIds.length > 0 ? (
            <Select value={ruleId} onValueChange={setRuleId}>
              <SelectTrigger>
                <SelectValue placeholder="Pick a rule…" />
              </SelectTrigger>
              <SelectContent>
                {ruleIds.map((id) => (
                  <SelectItem key={id} value={id}>
                    {id}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              value={ruleId}
              onChange={(e) => setRuleId(e.target.value)}
              placeholder="rule-id"
            />
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label>Step %</Label>
            <Input
              type="number"
              min="1"
              max="100"
              value={stepPct}
              onChange={(e) => setStepPct(Number(e.target.value) || 0)}
            />
          </div>
          <div>
            <Label>Interval (min)</Label>
            <Input
              type="number"
              min="1"
              value={stepMinutes}
              onChange={(e) => setStepMinutes(Number(e.target.value) || 0)}
            />
          </div>
        </div>
      </div>

      <div>
        <Label className="mb-1 block">Target weights</Label>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {variantKeys.map((v) => (
            <div key={v} className="flex items-center gap-2">
              <span className="text-sm font-mono w-20 truncate">{v}</span>
              <Input
                type="number"
                min="0"
                max="100"
                value={targets[v] ?? 0}
                onChange={(e) =>
                  setTargets((prev) => ({
                    ...prev,
                    [v]: Number(e.target.value) || 0,
                  }))
                }
              />
            </div>
          ))}
        </div>
      </div>

      <Button
        disabled={!ruleId || stepPct <= 0 || stepMinutes <= 0 || create.isPending}
        onClick={() =>
          create.mutate(
            {
              flagId: flag.id,
              env_id: environment.id,
              rule_id: ruleId,
              target_weights: targets,
              step_pct: stepPct,
              step_interval_seconds: stepMinutes * 60,
            },
            {
              onSuccess: () => toast.success('Auto-graduating rollout scheduled.'),
              onError: (err) =>
                toastError(err, { resource: 'rollout', action: 'schedule' }),
            },
          )
        }
      >
        Schedule
      </Button>
    </Card>
  );
}
