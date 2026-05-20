import { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import TagInput from './TagInput';

function makeIndividualRule(variant, userIds) {
  return {
    id: `individual-${variant}`,
    description: `Targeted users for ${variant}`,
    targetIndividual: true,
    conditions: [
      {
        attribute: 'userId',
        op: 'in',
        values: userIds,
      },
    ],
    rollout: { variant },
  };
}

function extractTargets(rules) {
  const map = {};
  rules.forEach((r) => {
    if (!r?.targetIndividual) return;
    const cond = (r.conditions || [])[0];
    const variant = r.rollout?.variant;
    if (!variant || !cond) return;
    map[variant] = [...(map[variant] || []), ...(cond.values || [])];
  });
  return map;
}

export default function IndividualTargetsSection({ variants = {}, rules = [], onChange }) {
  const variantKeys = Object.keys(variants);
  const targets = useMemo(() => extractTargets(rules), [rules]);
  const firstVariant = variantKeys[0];

  const update = (variant, userIds) => {
    const otherRules = rules.filter(
      (r) => !(r.targetIndividual && r.rollout?.variant === variant),
    );
    if (!userIds.length) {
      onChange(otherRules);
      return;
    }
    onChange([...otherRules, makeIndividualRule(variant, userIds)]);
  };

  if (!variantKeys.length) return null;

  return (
    <Card className="p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold">Targeted users</h3>
        <p className="text-xs text-muted-foreground">
          Always serve the chosen variant for these user IDs, regardless of rules below.
        </p>
      </div>
      <Tabs defaultValue={firstVariant}>
        <TabsList>
          {variantKeys.map((k) => (
            <TabsTrigger key={k} value={k} className="font-mono">
              {k}
              {targets[k]?.length ? (
                <span className="ml-2 text-xs text-muted-foreground">
                  ({targets[k].length})
                </span>
              ) : null}
            </TabsTrigger>
          ))}
        </TabsList>
        {variantKeys.map((k) => (
          <TabsContent key={k} value={k} className="mt-3">
            <TagInput
              value={targets[k] || []}
              onChange={(values) => update(k, values)}
              placeholder="Add user ID and press Enter…"
            />
          </TabsContent>
        ))}
      </Tabs>
    </Card>
  );
}
