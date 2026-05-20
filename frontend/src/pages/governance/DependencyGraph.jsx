import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Network, Inbox, ArrowRight } from 'lucide-react';

import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { ErrorMessage } from '@/components/ErrorMessage';
import { apiFetch } from '@/lib/api';

const NODE_W = 200;
const NODE_H = 60;
const H_GAP = 80;
const V_GAP = 24;
const PAD = 24;

// Layered layout: depth = longest dependency chain ending at this node.
// Nodes with no inbound edge are roots at depth 0.
function layoutComponent(nodes, edges) {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const incoming = new Map(nodes.map((n) => [n.key, []]));
  const outgoing = new Map(nodes.map((n) => [n.key, []]));
  for (const e of edges) {
    if (!byKey.has(e.from_flag_key) || !byKey.has(e.to_flag_key)) continue;
    // Edge: from depends on to. So to is the "root", from is downstream.
    // We want roots (prereqs) on the left -> dependents on the right.
    outgoing.get(e.to_flag_key).push(e.from_flag_key);
    incoming.get(e.from_flag_key).push(e.to_flag_key);
  }

  // Compute depth via Kahn-ish longest-path. Handles cycles gracefully (cap).
  const depth = new Map(nodes.map((n) => [n.key, 0]));
  let changed = true;
  let iter = 0;
  while (changed && iter < nodes.length + 5) {
    changed = false;
    for (const n of nodes) {
      const ins = incoming.get(n.key) || [];
      let maxIn = -1;
      for (const src of ins) {
        const d = depth.get(src) ?? 0;
        if (d > maxIn) maxIn = d;
      }
      const want = maxIn + 1;
      if ((depth.get(n.key) ?? 0) < want) {
        depth.set(n.key, want);
        changed = true;
      }
    }
    iter += 1;
  }

  // Bucket by depth.
  const layers = new Map();
  for (const n of nodes) {
    const d = depth.get(n.key) ?? 0;
    if (!layers.has(d)) layers.set(d, []);
    layers.get(d).push(n);
  }
  const layerKeys = Array.from(layers.keys()).sort((a, b) => a - b);

  // Position each layer.
  const positions = new Map();
  let maxRows = 0;
  for (const lk of layerKeys) {
    const layerNodes = layers.get(lk).sort((a, b) => a.key.localeCompare(b.key));
    layerNodes.forEach((n, i) => {
      positions.set(n.key, {
        x: PAD + lk * (NODE_W + H_GAP),
        y: PAD + i * (NODE_H + V_GAP),
      });
    });
    if (layerNodes.length > maxRows) maxRows = layerNodes.length;
  }

  const width = PAD * 2 + layerKeys.length * NODE_W + Math.max(0, layerKeys.length - 1) * H_GAP;
  const height = PAD * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * V_GAP;

  return { positions, width, height };
}

function findComponents(nodes, edges) {
  // Build undirected adjacency.
  const adj = new Map(nodes.map((n) => [n.key, new Set()]));
  for (const e of edges) {
    if (!adj.has(e.from_flag_key) || !adj.has(e.to_flag_key)) continue;
    adj.get(e.from_flag_key).add(e.to_flag_key);
    adj.get(e.to_flag_key).add(e.from_flag_key);
  }
  const seen = new Set();
  const comps = [];
  for (const n of nodes) {
    if (seen.has(n.key)) continue;
    const stack = [n.key];
    const compKeys = new Set();
    while (stack.length) {
      const k = stack.pop();
      if (seen.has(k)) continue;
      seen.add(k);
      compKeys.add(k);
      for (const nb of adj.get(k) || []) {
        if (!seen.has(nb)) stack.push(nb);
      }
    }
    const compNodes = nodes.filter((n) => compKeys.has(n.key));
    const compEdges = edges.filter(
      (e) => compKeys.has(e.from_flag_key) && compKeys.has(e.to_flag_key),
    );
    comps.push({ nodes: compNodes, edges: compEdges });
  }
  // Show non-trivial components (any edge) first, then isolated singletons last.
  comps.sort((a, b) => b.edges.length - a.edges.length || b.nodes.length - a.nodes.length);
  return comps;
}

function nodeFill(node) {
  if (node.archived) return 'fill-muted stroke-muted-foreground/40';
  if (node.stale) return 'fill-amber-50 dark:fill-amber-950/40 stroke-amber-400';
  return 'fill-blue-50 dark:fill-blue-950/40 stroke-blue-400';
}

function ComponentSvg({ component, projectKey }) {
  const navigate = useNavigate();
  const { nodes, edges } = component;
  const { positions, width, height } = useMemo(
    () => layoutComponent(nodes, edges),
    [nodes, edges],
  );

  if (nodes.length === 1 && edges.length === 0) {
    const only = nodes[0];
    return (
      <button
        type="button"
        onClick={() => navigate(`/projects/${projectKey}/flags/${only.key}`)}
        className="inline-flex items-center gap-2 rounded-md border px-3 py-2 hover:bg-muted text-left"
      >
        <code className="font-mono text-xs">{only.key}</code>
        <span className="text-sm text-muted-foreground truncate max-w-[200px]">{only.name}</span>
        {only.stale && (
          <Badge variant="outline" className="text-[10px]">
            stale
          </Badge>
        )}
        {only.archived && (
          <Badge variant="secondary" className="text-[10px]">
            archived
          </Badge>
        )}
      </button>
    );
  }

  return (
    <div className="overflow-auto">
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="min-w-full"
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" className="fill-muted-foreground" />
          </marker>
        </defs>
        {edges.map((e, i) => {
          const from = positions.get(e.to_flag_key);
          const to = positions.get(e.from_flag_key);
          if (!from || !to) return null;
          const x1 = from.x + NODE_W;
          const y1 = from.y + NODE_H / 2;
          const x2 = to.x;
          const y2 = to.y + NODE_H / 2;
          const cx = (x1 + x2) / 2;
          const d = `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
          return (
            <g key={`e-${i}`}>
              <path
                d={d}
                className="stroke-muted-foreground/60"
                fill="none"
                strokeWidth="1.5"
                markerEnd="url(#arrow)"
              />
              {e.required_variant && typeof e.required_variant === 'string' && (
                <text
                  x={cx}
                  y={(y1 + y2) / 2 - 4}
                  textAnchor="middle"
                  className="fill-muted-foreground text-[10px] font-mono"
                >
                  ={e.required_variant}
                </text>
              )}
            </g>
          );
        })}
        {nodes.map((n) => {
          const p = positions.get(n.key);
          if (!p) return null;
          return (
            <g
              key={n.key}
              transform={`translate(${p.x},${p.y})`}
              className="cursor-pointer"
              onClick={() => navigate(`/projects/${projectKey}/flags/${n.key}`)}
            >
              <rect
                width={NODE_W}
                height={NODE_H}
                rx="6"
                ry="6"
                className={nodeFill(n)}
                strokeWidth="1.5"
              />
              <text
                x="12"
                y="22"
                className="fill-foreground text-[13px] font-medium"
              >
                {n.name.length > 22 ? `${n.name.slice(0, 22)}…` : n.name}
              </text>
              <text
                x="12"
                y="40"
                className="fill-muted-foreground text-[11px] font-mono"
              >
                {n.key.length > 26 ? `${n.key.slice(0, 26)}…` : n.key}
              </text>
              {n.stale && (
                <text
                  x={NODE_W - 8}
                  y="22"
                  textAnchor="end"
                  className="fill-amber-600 dark:fill-amber-400 text-[10px] font-medium"
                >
                  stale
                </text>
              )}
              {n.archived && (
                <text
                  x={NODE_W - 8}
                  y="40"
                  textAnchor="end"
                  className="fill-muted-foreground text-[10px]"
                >
                  archived
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function DependencyGraph() {
  const { projectKey } = useParams();

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['governance', 'dependency-graph', projectKey],
    queryFn: () => apiFetch(`/projects/${projectKey}/flag-dependency-graph`),
    enabled: Boolean(projectKey),
  });

  const components = useMemo(() => {
    if (!data) return [];
    return findComponents(data.nodes || [], data.edges || []);
  }, [data]);

  const connectedComponents = components.filter((c) => c.edges.length > 0);
  const singletons = components.filter((c) => c.edges.length === 0);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
          <Network className="h-5 w-5" />
          Flag dependency graph
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Each chain shows prerequisites on the left, dependent flags on the right. Click a flag
          to open its detail page.
        </p>
      </header>

      {isError && <ErrorMessage error={error} ctx={{ resource: 'dependency graph' }} />}

      {isLoading ? (
        <Card className="p-6 space-y-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </Card>
      ) : components.length === 0 ? (
        <Card className="p-12 flex flex-col items-center justify-center text-center">
          <Inbox className="h-10 w-10 text-muted-foreground mb-3" />
          <h2 className="text-lg font-medium">No flags in this project</h2>
          <p className="text-sm text-muted-foreground">
            Create a flag with prerequisites to see a dependency chain here.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {connectedComponents.length > 0 && (
            <div className="space-y-4">
              {connectedComponents.map((c, idx) => (
                <Card key={`cc-${idx}`} className="p-4">
                  <div className="text-xs uppercase text-muted-foreground mb-3 inline-flex items-center gap-1">
                    Chain {idx + 1}
                    <ArrowRight className="h-3 w-3" />
                    <span>{c.nodes.length} flags · {c.edges.length} edges</span>
                  </div>
                  <ComponentSvg component={c} projectKey={projectKey} />
                </Card>
              ))}
            </div>
          )}
          {singletons.length > 0 && (
            <Card className="p-4">
              <div className="text-xs uppercase text-muted-foreground mb-3">
                Standalone flags ({singletons.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {singletons.map((c) => (
                  <ComponentSvg
                    key={c.nodes[0].key}
                    component={c}
                    projectKey={projectKey}
                  />
                ))}
              </div>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
