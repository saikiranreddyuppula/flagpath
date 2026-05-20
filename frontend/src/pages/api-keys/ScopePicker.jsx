import { useMemo } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  RBAC_RESOURCES,
  RBAC_ACTIONS,
  RBAC_EXTRA_ACTIONS,
} from '@/lib/queries-admin';
import { cn } from '@/lib/utils';

/**
 * Scope picker embedded in the API-key creation flow.
 *
 * SDK kinds default to a sensible scope (`sdk:read`) — admins can broaden or
 * narrow. Server/dashboard keys start empty and force the operator to pick.
 *
 *   value:    string[]   — current selected scopes
 *   onChange: (next: string[]) => void
 *   kind:     "server" | "client" | "sdk"  (used only to show the right hints)
 */
export default function ScopePicker({ value = [], onChange, kind = 'server' }) {
  const set = useMemo(() => new Set(value), [value]);

  function commit(next) {
    onChange?.(Array.from(new Set(next)).sort());
  }

  function togglePerm(perm, checked) {
    if (checked) commit([...value, perm]);
    else commit(value.filter((p) => p !== perm));
  }

  function toggleResourceAll(resource, checked) {
    if (checked) {
      const next = value.filter((p) => !p.startsWith(`${resource}:`));
      next.push(`${resource}:*`);
      commit(next);
    } else {
      commit(value.filter((p) => p !== `${resource}:*` && !p.startsWith(`${resource}:`)));
    }
  }

  const rows = [
    { resource: 'sdk', actions: ['read'], hint: 'Standard SDK access — fetch /sdk/v1/config and evaluate flags.' },
    ...RBAC_RESOURCES.map((r) => ({ resource: r, actions: actionsFor(r) })),
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2 rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
        <span className="leading-relaxed">
          Scopes restrict what this API key can do. Most SDK keys only need{' '}
          <code className="font-mono">sdk:read</code>. Server keys talking to the admin
          API need explicit scopes — start narrow.
        </span>
      </div>

      {/* Live preview of selected scopes. */}
      <div className="flex flex-wrap gap-1.5">
        {value.length === 0 ? (
          <span className="text-xs text-muted-foreground italic">No scopes selected</span>
        ) : (
          value.map((p) => (
            <Badge key={p} variant="secondary" className="font-mono text-[10px]">
              {p}
            </Badge>
          ))
        )}
      </div>

      <div className="rounded-md border overflow-hidden">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-muted/30 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="text-left font-medium py-2 px-3 w-44">Resource</th>
              {RBAC_ACTIONS.map((a) => (
                <th key={a} className="font-medium py-2 px-2 w-16 text-center">
                  {a}
                </th>
              ))}
              <th className="font-medium py-2 px-2 w-16 text-center">approve</th>
              <th className="font-medium py-2 pr-3 w-20 text-center">all</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ resource, actions, hint }) => {
              const wildcard = set.has(`${resource}:*`);
              return (
                <tr key={resource} className="border-t">
                  <th className="text-left font-mono text-xs py-2 px-3">
                    {hint ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-help underline decoration-dotted">
                            {resource}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{hint}</TooltipContent>
                      </Tooltip>
                    ) : (
                      resource
                    )}
                  </th>
                  {RBAC_ACTIONS.map((action) => (
                    <td key={action} className="text-center py-2 px-2">
                      {actions.includes(action) ? (
                        <Checkbox
                          aria-label={`${resource}:${action}`}
                          checked={set.has(`${resource}:${action}`) || wildcard}
                          className={cn(wildcard && 'opacity-50')}
                          onCheckedChange={(c) =>
                            togglePerm(`${resource}:${action}`, c === true)
                          }
                        />
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  ))}
                  <td className="text-center py-2 px-2">
                    {actions.includes('approve') ? (
                      <Checkbox
                        aria-label={`${resource}:approve`}
                        checked={set.has(`${resource}:approve`) || wildcard}
                        className={cn(wildcard && 'opacity-50')}
                        onCheckedChange={(c) =>
                          togglePerm(`${resource}:approve`, c === true)
                        }
                      />
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="text-center py-2 pr-3">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex">
                          <Checkbox
                            aria-label={`${resource}:*`}
                            checked={wildcard}
                            onCheckedChange={(c) =>
                              toggleResourceAll(resource, c === true)
                            }
                          />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        <span className="font-mono text-xs">{resource}:*</span>
                      </TooltipContent>
                    </Tooltip>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* SDK-kind hint. */}
      {(kind === 'sdk' || kind === 'client') && value.length === 0 && (
        <p className="text-xs text-muted-foreground">
          Tip: SDK keys typically only need <code className="font-mono">sdk:read</code>.
        </p>
      )}

      {/* Hidden label so screen readers find the picker section. */}
      <Label className="sr-only">Scopes</Label>
    </div>
  );
}

function actionsFor(resource) {
  const extra = RBAC_EXTRA_ACTIONS[resource] || [];
  return [...RBAC_ACTIONS, ...extra];
}

/** Default scope set per kind, used by CreateApiKeyDialog when initializing. */
export function defaultScopesForKind(kind) {
  if (kind === 'sdk' || kind === 'client') return ['sdk:read'];
  return [];
}
