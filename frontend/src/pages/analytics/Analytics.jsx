import { useMemo } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { Activity, Inbox, BarChart3, ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { apiFetch } from '@/lib/api';
import { useEnvironments, useFlags } from '@/lib/queries';
import { ErrorMessage } from '@/components/ErrorMessage';
import { formatDate, formatRelative } from '@/lib/utils';

// Blue-leaning palette; first slot is the primary slate-blue. Repeats with
// modulo when there are more variants than colors.
const PALETTE = [
  'hsl(217 91% 60%)',
  'hsl(199 89% 48%)',
  'hsl(262 83% 58%)',
  'hsl(186 100% 42%)',
  'hsl(231 48% 48%)',
  'hsl(290 67% 50%)',
];

const RANGES = [
  { value: '24h', label: 'Last 24h' },
  { value: '7d', label: 'Last 7 days' },
  { value: '30d', label: 'Last 30 days' },
];

function useAnalyticsQuery(key, search) {
  return useQuery({
    queryKey: ['analytics', key, search.toString()],
    queryFn: () => apiFetch(`/analytics/${key}?${search.toString()}`),
    staleTime: 30_000,
  });
}

function StatCard({ label, value, sub }) {
  return (
    <Card className="p-4 flex flex-col gap-1">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="text-2xl font-semibold tabular-nums">{value}</div>
      {sub ? <div className="text-xs text-muted-foreground">{sub}</div> : null}
    </Card>
  );
}

function ProjectAnalytics({ projectKey, projectId, envId, range }) {
  const search = useMemo(() => {
    const s = new URLSearchParams();
    if (projectId) s.set('project_id', projectId);
    if (envId) s.set('env_id', envId);
    s.set('range', range);
    return s;
  }, [projectId, envId, range]);

  const statsQ = useAnalyticsQuery('eval-stats', search);
  const navigate = useNavigate();

  const series = statsQ.data?.series || [];
  const topFlags = statsQ.data?.top_flags || [];
  const total = useMemo(
    () => series.reduce((acc, s) => acc + (s.count || 0), 0),
    [series],
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          label="Total evaluations"
          value={total.toLocaleString()}
          sub={`Across the selected ${range}`}
        />
        <StatCard
          label="Active flags"
          value={topFlags.length}
          sub="Flags with traffic in this window"
        />
        <StatCard
          label="Window"
          value={RANGES.find((r) => r.value === range)?.label || range}
        />
      </div>

      {statsQ.isError ? (
        <ErrorMessage error={statsQ.error} ctx={{ resource: 'analytics' }} />
      ) : null}

      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-medium flex items-center gap-2">
            <Activity className="h-4 w-4 text-primary" />
            Evaluations per day
          </h2>
        </div>
        {statsQ.isLoading ? (
          <div className="h-64 animate-pulse rounded bg-muted" />
        ) : series.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-muted-foreground">
            <Inbox className="h-8 w-8 mb-2" />
            No evaluations recorded in this window.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={series}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={12} />
              <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
              <Tooltip
                contentStyle={{
                  background: 'hsl(var(--popover))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              />
              <Line
                type="monotone"
                dataKey="count"
                stroke={PALETTE[0]}
                strokeWidth={2}
                dot={{ r: 3 }}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </Card>

      <Card className="p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-medium flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" />
            Top flags by evaluations
          </h2>
        </div>
        {statsQ.isLoading ? (
          <div className="h-64 animate-pulse rounded bg-muted" />
        ) : topFlags.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-center text-sm text-muted-foreground">
            <Inbox className="h-8 w-8 mb-2" />
            No flag traffic yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={Math.max(260, topFlags.length * 28)}>
            <BarChart data={topFlags} layout="vertical" margin={{ left: 24 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis type="number" stroke="hsl(var(--muted-foreground))" fontSize={12} />
              <YAxis
                dataKey="flag_key"
                type="category"
                width={150}
                stroke="hsl(var(--muted-foreground))"
                fontSize={12}
              />
              <Tooltip
                contentStyle={{
                  background: 'hsl(var(--popover))',
                  border: '1px solid hsl(var(--border))',
                  borderRadius: 6,
                  fontSize: 12,
                }}
              />
              <Bar
                dataKey="count"
                fill={PALETTE[0]}
                radius={[0, 4, 4, 0]}
                onClick={(d) =>
                  navigate(
                    `/projects/${projectKey}/analytics?flag=${encodeURIComponent(d.flag_key)}`,
                  )
                }
                style={{ cursor: 'pointer' }}
              />
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>
    </div>
  );
}

function FlagDrillDown({ flagKey, projectKey, projectId, envId, range, flagId }) {
  const summarySearch = useMemo(() => {
    const s = new URLSearchParams();
    if (flagId) s.set('flag_id', flagId);
    if (envId) s.set('env_id', envId);
    s.set('range', range);
    return s;
  }, [flagId, envId, range]);

  const exposuresSearch = useMemo(() => {
    const s = new URLSearchParams();
    if (flagId) s.set('flag_id', flagId);
    if (envId) s.set('env_id', envId);
    s.set('range', range);
    s.set('limit', '50');
    return s;
  }, [flagId, envId, range]);

  const seriesSearch = useMemo(() => {
    const s = new URLSearchParams();
    if (projectId) s.set('project_id', projectId);
    if (flagId) s.set('flag_id', flagId);
    if (envId) s.set('env_id', envId);
    s.set('range', range);
    s.set('group_by_variant', 'true');
    return s;
  }, [projectId, flagId, envId, range]);

  const summaryQ = useQuery({
    queryKey: ['analytics', 'flag-summary', summarySearch.toString()],
    queryFn: () => apiFetch(`/analytics/flag-summary?${summarySearch.toString()}`),
    enabled: !!flagId,
  });
  const exposuresQ = useQuery({
    queryKey: ['analytics', 'exposures', exposuresSearch.toString()],
    queryFn: () => apiFetch(`/analytics/exposures?${exposuresSearch.toString()}`),
    enabled: !!flagId,
  });
  const seriesQ = useQuery({
    queryKey: ['analytics', 'eval-stats', seriesSearch.toString()],
    queryFn: () => apiFetch(`/analytics/eval-stats?${seriesSearch.toString()}`),
    enabled: !!flagId,
  });

  // Pivot the per-variant series into a Recharts-friendly wide shape:
  // [{day: ..., on: 123, off: 45}, ...]. Variants seen across the window
  // become the line series — we render one Line per variant.
  const { pivot, variants } = useMemo(() => {
    const rows = seriesQ.data?.series || [];
    const by = new Map();
    const seenVariants = new Set();
    for (const r of rows) {
      seenVariants.add(r.variant || '');
      const day = r.day;
      if (!by.has(day)) by.set(day, { day });
      by.get(day)[r.variant || ''] = (by.get(day)[r.variant || ''] || 0) + (r.count || 0);
    }
    return {
      pivot: Array.from(by.values()).sort((a, b) => (a.day < b.day ? -1 : 1)),
      variants: Array.from(seenVariants),
    };
  }, [seriesQ.data]);

  const distribution = summaryQ.data?.distribution || [];
  const total = summaryQ.data?.total || 0;
  const lastEvaluatedAt = summaryQ.data?.last_evaluated_at;
  const exposures = exposuresQ.data?.items || [];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <StatCard
          label="Total evaluations"
          value={total.toLocaleString()}
          sub={`Window: ${range}`}
        />
        <StatCard
          label="Variants seen"
          value={distribution.length}
          sub={
            distribution[0] ? (
              <span>
                Top: <code className="font-mono">{distribution[0].variant || '(default)'}</code>
              </span>
            ) : null
          }
        />
        <StatCard
          label="Last evaluation"
          value={lastEvaluatedAt ? formatRelative(lastEvaluatedAt) : '—'}
          sub={lastEvaluatedAt ? formatDate(lastEvaluatedAt) : null}
        />
      </div>

      {summaryQ.isError && <ErrorMessage error={summaryQ.error} ctx={{ resource: 'flag analytics' }} />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-4">
          <h2 className="text-sm font-medium mb-3">Variant distribution</h2>
          {summaryQ.isLoading ? (
            <div className="h-64 animate-pulse rounded bg-muted" />
          ) : distribution.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-sm text-muted-foreground">
              <Inbox className="h-8 w-8 mb-2" />
              No evaluations yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <PieChart>
                <Pie
                  data={distribution}
                  dataKey="count"
                  nameKey="variant"
                  innerRadius={45}
                  outerRadius={90}
                  label={(d) => d.variant || '(default)'}
                >
                  {distribution.map((d, i) => (
                    <Cell key={d.variant + i} fill={PALETTE[i % PALETTE.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    background: 'hsl(var(--popover))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </Card>

        <Card className="p-4">
          <h2 className="text-sm font-medium mb-3">Per-variant trend</h2>
          {seriesQ.isLoading ? (
            <div className="h-64 animate-pulse rounded bg-muted" />
          ) : pivot.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-sm text-muted-foreground">
              <Inbox className="h-8 w-8 mb-2" />
              No traffic yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <LineChart data={pivot}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="day" stroke="hsl(var(--muted-foreground))" fontSize={12} />
                <YAxis stroke="hsl(var(--muted-foreground))" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    background: 'hsl(var(--popover))',
                    border: '1px solid hsl(var(--border))',
                    borderRadius: 6,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {variants.map((v, i) => (
                  <Line
                    key={v || '(default)'}
                    type="monotone"
                    dataKey={v}
                    name={v || '(default)'}
                    stroke={PALETTE[i % PALETTE.length]}
                    strokeWidth={2}
                    dot={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </Card>
      </div>

      <Card className="p-0">
        <div className="p-4 border-b">
          <h2 className="text-sm font-medium">Recent exposures (sampled)</h2>
          <p className="text-xs text-muted-foreground">
            5% of evaluations are stored after the first 100 per flag/env. Context
            hashes are SHA-256; raw context is never persisted.
          </p>
        </div>
        {exposuresQ.isLoading ? (
          <div className="p-6 space-y-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-8 animate-pulse rounded bg-muted" />
            ))}
          </div>
        ) : exposures.length === 0 ? (
          <div className="p-12 flex flex-col items-center justify-center text-center text-sm text-muted-foreground">
            <Inbox className="h-8 w-8 mb-2" />
            No exposures captured for this flag in this window.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-muted/50">
                <tr className="text-left">
                  <th className="px-4 py-2 font-medium">When</th>
                  <th className="px-4 py-2 font-medium">Variant</th>
                  <th className="px-4 py-2 font-medium">Reason</th>
                  <th className="px-4 py-2 font-medium">Rule</th>
                  <th className="px-4 py-2 font-medium">Context</th>
                </tr>
              </thead>
              <tbody>
                {exposures.map((e) => (
                  <tr key={e.id} className="border-t">
                    <td className="px-4 py-2 whitespace-nowrap">
                      {formatRelative(e.evaluated_at)}
                    </td>
                    <td className="px-4 py-2">
                      <Badge variant="outline" className="font-mono">
                        {e.variant || '(default)'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 font-mono">{e.reason_kind || '—'}</td>
                    <td className="px-4 py-2 font-mono">
                      {e.rule_id ? e.rule_id.slice(0, 8) : '—'}
                    </td>
                    <td className="px-4 py-2 font-mono text-muted-foreground">
                      {e.context_hash ? e.context_hash.slice(0, 12) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function Analytics() {
  const { projectKey } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const flagKey = searchParams.get('flag') || '';
  const range = searchParams.get('range') || '7d';
  // Environment is selected via local-storage by the global EnvironmentSwitcher.
  // We mirror its value here so the analytics queries scope to the same env.
  const envKey = searchParams.get('env') || localStorage.getItem('flagstone-env') || '';

  // Look up project + env IDs (the analytics endpoints take IDs, not keys).
  const projectsQ = useQuery({
    queryKey: ['projects'],
    queryFn: () => apiFetch('/projects'),
    staleTime: 60_000,
  });
  const project = useMemo(
    () => projectsQ.data?.items?.find((p) => p.key === projectKey),
    [projectsQ.data, projectKey],
  );
  const envsQ = useEnvironments(projectKey);
  const envs = envsQ.data?.items || [];
  const currentEnv =
    envs.find((e) => e.key === envKey) || envs.find((e) => e.key === 'prod') || envs[0];

  const flagsQ = useFlags(projectKey);
  const flag = useMemo(
    () => (flagsQ.data?.items || []).find((f) => f.key === flagKey),
    [flagsQ.data, flagKey],
  );

  function setParam(name, value) {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set(name, value);
    } else {
      next.delete(name);
    }
    setSearchParams(next, { replace: true });
  }

  return (
    <div className="space-y-6">
      <header className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          {flagKey ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setParam('flag', '')}
              className="gap-1 -ml-2"
            >
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
          ) : null}
          <h1 className="text-2xl font-semibold tracking-tight flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Analytics
            {flagKey && (
              <>
                <span className="text-muted-foreground">/</span>
                <code className="font-mono text-base">{flagKey}</code>
              </>
            )}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={currentEnv?.key || ''} onValueChange={(v) => setParam('env', v)}>
            <SelectTrigger className="w-44">
              <SelectValue placeholder="Environment" />
            </SelectTrigger>
            <SelectContent>
              {envs.map((e) => (
                <SelectItem key={e.id} value={e.key}>
                  <span className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ background: e.color }}
                    />
                    {e.name}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={range} onValueChange={(v) => setParam('range', v)}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </header>

      {flagKey ? (
        <FlagDrillDown
          flagKey={flagKey}
          projectKey={projectKey}
          projectId={project?.id}
          flagId={flag?.id}
          envId={currentEnv?.id}
          range={range}
        />
      ) : (
        <ProjectAnalytics
          projectKey={projectKey}
          projectId={project?.id}
          envId={currentEnv?.id}
          range={range}
        />
      )}
    </div>
  );
}
