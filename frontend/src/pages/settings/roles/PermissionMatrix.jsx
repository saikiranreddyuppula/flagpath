import { useMemo } from 'react';
import { Lock } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  RBAC_RESOURCES,
  RBAC_ACTIONS,
  RBAC_EXTRA_ACTIONS,
} from '@/lib/queries-admin';
import { cn } from '@/lib/utils';

/**
 * Resource × action permission grid.
 *
 * Renders a checkbox grid where each row is a resource and each column an
 * action. Plus an `approve` column on the `pending_change` row only.
 *
 * Wildcard support (UX, the underlying value is still a flat permission
 * array of `<resource>:<action>` strings):
 *  - the bottom "All actions" column toggles `<resource>:*` (sets a row).
 *  - the right "All resources" row toggles `*:<action>` (sets a column).
 *  - the top-left master cell toggles `*:*`.
 *
 * Props:
 *   value: string[]   — current permissions
 *   onChange: (next: string[]) => void
 *   readOnly?: boolean — render checkboxes disabled (system roles)
 */
export default function PermissionMatrix({ value = [], onChange, readOnly = false }) {
  const set = useMemo(() => new Set(value), [value]);

  const has = (resource, action) => {
    if (set.has('*:*')) return true;
    if (set.has(`${resource}:*`)) return true;
    if (set.has(`*:${action}`)) return true;
    return set.has(`${resource}:${action}`);
  };

  // Did the cell come from a wildcard rather than its exact permission string?
  // Used to render the wildcard-derived state visually distinct (still ticked,
  // but greyed because individual toggling has no effect while the wildcard is
  // present).
  const isFromWildcard = (resource, action) => {
    if (set.has(`${resource}:${action}`)) return false;
    return (
      set.has('*:*') || set.has(`${resource}:*`) || set.has(`*:${action}`)
    );
  };

  function commit(next) {
    if (readOnly) return;
    // De-dupe and stable sort so the array stays predictable.
    const uniq = Array.from(new Set(next)).sort();
    onChange?.(uniq);
  }

  function togglePerm(resource, action, checked) {
    const perm = `${resource}:${action}`;
    if (checked) {
      commit([...value, perm]);
    } else {
      // If the cell is currently ticked because of a wildcard, untick by
      // expanding the wildcard into the individual permissions and removing
      // the requested one.
      const next = value.filter((p) => p !== perm);
      // Expand `*:*`
      if (set.has('*:*')) {
        const without = next.filter((p) => p !== '*:*');
        for (const r of RBAC_RESOURCES) {
          for (const a of allActionsFor(r)) {
            if (r === resource && a === action) continue;
            without.push(`${r}:${a}`);
          }
        }
        return commit(without);
      }
      // Expand `<resource>:*`
      if (set.has(`${resource}:*`)) {
        const without = next.filter((p) => p !== `${resource}:*`);
        for (const a of allActionsFor(resource)) {
          if (a === action) continue;
          without.push(`${resource}:${a}`);
        }
        return commit(without);
      }
      // Expand `*:<action>`
      if (set.has(`*:${action}`)) {
        const without = next.filter((p) => p !== `*:${action}`);
        for (const r of RBAC_RESOURCES) {
          if (!allActionsFor(r).includes(action)) continue;
          if (r === resource) continue;
          without.push(`${r}:${action}`);
        }
        return commit(without);
      }
      commit(next);
    }
  }

  function toggleResourceAll(resource, checked) {
    if (checked) {
      // Drop any individual perms for the resource and replace with `<resource>:*`.
      const next = value.filter((p) => !p.startsWith(`${resource}:`));
      next.push(`${resource}:*`);
      commit(next);
    } else {
      const next = value.filter(
        (p) => p !== `${resource}:*` && !p.startsWith(`${resource}:`),
      );
      commit(next);
    }
  }

  function toggleActionAll(action, checked) {
    if (checked) {
      const next = value.filter((p) => !p.endsWith(`:${action}`));
      next.push(`*:${action}`);
      commit(next);
    } else {
      const next = value.filter(
        (p) => p !== `*:${action}` && !p.endsWith(`:${action}`),
      );
      commit(next);
    }
  }

  function toggleMaster(checked) {
    if (checked) {
      commit(['*:*']);
    } else {
      commit([]);
    }
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b">
            <th className="text-left font-medium text-muted-foreground py-2 pr-4 w-44">
              Resource
            </th>
            {RBAC_ACTIONS.map((a) => (
              <th key={a} className="font-medium text-muted-foreground py-2 px-2 w-20 text-center">
                {a}
              </th>
            ))}
            <th className="font-medium text-muted-foreground py-2 px-2 w-20 text-center">
              approve
            </th>
            <th className="font-medium text-muted-foreground py-2 pl-4 w-28 text-center">
              All actions
            </th>
          </tr>
        </thead>
        <tbody>
          {RBAC_RESOURCES.map((resource) => {
            const rowHasWildcard = set.has(`${resource}:*`) || set.has('*:*');
            return (
              <tr key={resource} className="border-b last:border-0">
                <th className="text-left font-mono text-xs py-2 pr-4">
                  {resource}
                </th>
                {RBAC_ACTIONS.map((action) => (
                  <td key={action} className="text-center py-2 px-2">
                    <Cell
                      checked={has(resource, action)}
                      ghost={isFromWildcard(resource, action)}
                      readOnly={readOnly}
                      onChange={(c) => togglePerm(resource, action, c)}
                    />
                  </td>
                ))}
                {/* approve column — only meaningful on pending_change */}
                <td className="text-center py-2 px-2">
                  {resource === 'pending_change' ? (
                    <Cell
                      checked={has(resource, 'approve')}
                      ghost={isFromWildcard(resource, 'approve')}
                      readOnly={readOnly}
                      onChange={(c) => togglePerm(resource, 'approve', c)}
                    />
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td className="text-center py-2 pl-4">
                  <Cell
                    checked={rowHasWildcard}
                    ghost={set.has('*:*')}
                    readOnly={readOnly}
                    onChange={(c) => toggleResourceAll(resource, c)}
                    label={`${resource}:*`}
                  />
                </td>
              </tr>
            );
          })}

          {/* "All resources" footer row: master + per-action wildcards. */}
          <tr className="border-t bg-muted/30">
            <th className="text-left font-medium text-muted-foreground py-2 pr-4">
              All resources
            </th>
            {RBAC_ACTIONS.map((action) => (
              <td key={action} className="text-center py-2 px-2">
                <Cell
                  checked={set.has(`*:${action}`) || set.has('*:*')}
                  ghost={set.has('*:*')}
                  readOnly={readOnly}
                  onChange={(c) => toggleActionAll(action, c)}
                  label={`*:${action}`}
                />
              </td>
            ))}
            <td className="text-center py-2 px-2">
              <Cell
                checked={set.has('*:approve') || set.has('*:*')}
                ghost={set.has('*:*')}
                readOnly={readOnly}
                onChange={(c) => toggleActionAll('approve', c)}
                label="*:approve"
              />
            </td>
            <td className="text-center py-2 pl-4">
              <Cell
                checked={set.has('*:*')}
                readOnly={readOnly}
                onChange={(c) => toggleMaster(c)}
                label="*:*"
              />
            </td>
          </tr>
        </tbody>
      </table>
      {readOnly && (
        <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
          <Lock className="h-3.5 w-3.5" />
          System roles are immutable.
        </div>
      )}
    </div>
  );
}

// Reasonable default action list for any resource. `approve` is only meaningful
// on `pending_change`.
function allActionsFor(resource) {
  const extra = RBAC_EXTRA_ACTIONS[resource] || [];
  return [...RBAC_ACTIONS, ...extra];
}

function Cell({ checked, ghost = false, readOnly, onChange, label }) {
  const cb = (
    <Checkbox
      checked={checked}
      disabled={readOnly}
      onCheckedChange={(c) => onChange?.(c === true)}
      aria-label={label}
      className={cn(ghost && 'opacity-50')}
    />
  );
  if (!label) return cb;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex">{cb}</span>
      </TooltipTrigger>
      <TooltipContent>
        <span className="font-mono text-xs">{label}</span>
      </TooltipContent>
    </Tooltip>
  );
}
