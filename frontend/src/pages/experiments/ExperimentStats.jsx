import { useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, BarChart3 } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';

import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';

import { useFlag, useFlags, useEnvironments, useFlagStats } from '@/lib/queries';

export default function ExperimentStats() {
  const { projectKey, flagKey } = useParams();
  const { data: flagsData } = useFlags(projectKey);
  const flagListItem = useMemo(
    () => (flagsData?.items || []).find((f) => f.key === flagKey),
    [flagsData, flagKey],
  );
  const { data: flag } = useFlag(flagListItem?.id);
  const { data: envs } = useEnvironments(projectKey);

  const [envId, setEnvId] = useState('');
  const [event, setEvent] = useState('signup');
  const [range, setRange] = useState('7d');

  const effectiveEnv = envId || envs?.items?.[0]?.id || '';
  const { data: stats, isLoading } = useFlagStats(
    flagListItem?.id,
    effectiveEnv,
    event,
    range,
  );

  const variants = stats?.variants || [];
  const chartData = variants.map((v) => ({
    variant: v.variant,
    rate: Number((v.rate * 100).toFixed(2)),
    exposures: v.exposures,
    conversions: v.conversions,
    isControl: v.is_control,
    significant: v.significant,
  }));

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to={`/projects/${projectKey}/flags/${flagKey}`}>
            <ArrowLeft className="h-4 w-4 mr-1" /> Flag
          </Link>
        </Button>
        <h1 className="text-2xl font-semibold flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-blue-600" /> A/B stats for {flag?.name || flagKey}
        </h1>
        <p className="text-sm text-muted-foreground">
          Compares per-variant conversion rates with a two-proportion z-test against the
          alphabetically first variant (control).
        </p>
      </div>

      <Card className="p-4 grid grid-cols-1 md:grid-cols-[1fr_1fr_140px] gap-3 items-end">
        <div>
          <Label>Environment</Label>
          <Select value={effectiveEnv} onValueChange={setEnvId}>
            <SelectTrigger>
              <SelectValue placeholder="Pick env…" />
            </SelectTrigger>
            <SelectContent>
              {(envs?.items || []).map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label>Conversion event name</Label>
          <Input value={event} onChange={(e) => setEvent(e.target.value)} placeholder="signup" />
        </div>
        <div>
          <Label>Range</Label>
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1d">1 day</SelectItem>
              <SelectItem value="7d">7 days</SelectItem>
              <SelectItem value="30d">30 days</SelectItem>
              <SelectItem value="90d">90 days</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Card>

      {isLoading && <Skeleton className="h-72 w-full" />}

      {!isLoading && variants.length === 0 && (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          No exposures or conversions in the selected range.
        </Card>
      )}

      {!isLoading && variants.length > 0 && (
        <>
          <Card className="p-4">
            <h2 className="font-semibold mb-2">Conversion rate by variant</h2>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="variant" />
                <YAxis unit="%" />
                <Tooltip />
                <Bar dataKey="rate">
                  {chartData.map((d, idx) => (
                    <Cell
                      key={d.variant}
                      fill={
                        d.isControl
                          ? '#94a3b8'
                          : d.significant
                            ? '#2563eb'
                            : '#60a5fa'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </Card>

          <Card className="p-4">
            <h2 className="font-semibold mb-3">Variant details</h2>
            <div className="space-y-2">
              {variants.map((v) => (
                <div
                  key={v.variant}
                  className="flex items-center gap-3 p-2 border rounded"
                >
                  <Badge
                    variant={v.is_control ? 'secondary' : 'outline'}
                    className="font-mono"
                  >
                    {v.variant}
                  </Badge>
                  {v.is_control && <Badge variant="outline">control</Badge>}
                  {!v.is_control && v.significant && (
                    <Badge className="bg-blue-600 hover:bg-blue-700">significant</Badge>
                  )}
                  <div className="text-sm text-muted-foreground">
                    {v.exposures} exposures &middot; {v.conversions} conversions
                    &middot; rate {(v.rate * 100).toFixed(2)}%
                  </div>
                  {!v.is_control && typeof v.lift_pct === 'number' && (
                    <div className="text-sm ml-auto">
                      lift {v.lift_pct >= 0 ? '+' : ''}
                      {v.lift_pct.toFixed(2)}% &middot; p={v.p_value.toFixed(4)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
