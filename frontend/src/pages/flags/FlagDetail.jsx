import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Code2, Archive } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ErrorMessage } from '@/components/ErrorMessage';
import SdkSnippetDrawer from '@/components/SdkSnippetDrawer';

import { useFlag, useFlags, useEnvironments, useArchiveFlag } from '@/lib/queries';
import { useRecentsStore } from '@/store/recents';
import TargetingTab from './tabs/TargetingTab';
import VariantsTab from './tabs/VariantsTab';
import SettingsTab from './tabs/SettingsTab';
import HistoryTab from './tabs/HistoryTab';
import AutoGraduateSection from './AutoGraduateSection';
import { cn } from '@/lib/utils';

export default function FlagDetail() {
  const { projectKey, flagKey } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') || 'targeting';
  const envParam = searchParams.get('env');
  const [snippetOpen, setSnippetOpen] = useState(false);
  const pushVisit = useRecentsStore((s) => s.pushVisit);

  const { data: flagsData } = useFlags(projectKey);
  const flagListItem = useMemo(
    () => (flagsData?.items || []).find((f) => f.key === flagKey),
    [flagsData, flagKey],
  );

  const { data: flag, isLoading, error } = useFlag(flagListItem?.id);
  const { data: envData } = useEnvironments(projectKey);
  const archiveFlag = useArchiveFlag(projectKey);

  const environments = useMemo(() => envData?.items || [], [envData]);

  const activeEnv = useMemo(() => {
    if (!environments.length) return null;
    return environments.find((e) => e.key === envParam) || environments[0];
  }, [envParam, environments]);

  useEffect(() => {
    if (activeEnv && envParam !== activeEnv.key) {
      const next = new URLSearchParams(searchParams);
      next.set('env', activeEnv.key);
      setSearchParams(next, { replace: true });
    }
  }, [activeEnv, envParam, searchParams, setSearchParams]);

  // Track this flag as a recent visit for the command palette.
  useEffect(() => {
    if (flag?.key && projectKey) {
      pushVisit({
        key: `flag:${projectKey}:${flag.key}`,
        type: 'flag',
        title: flag.name || flag.key,
        subtitle: flag.key,
        href: `/projects/${projectKey}/flags/${flag.key}`,
        projectKey,
      });
    }
  }, [flag?.key, flag?.name, projectKey, pushVisit]);

  const setTab = (t) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', t);
    setSearchParams(next, { replace: true });
  };

  const setEnv = (k) => {
    const next = new URLSearchParams(searchParams);
    next.set('env', k);
    setSearchParams(next, { replace: true });
  };

  if (error) {
    return <ErrorMessage error={error} ctx={{ resource: 'flag' }} />;
  }

  if (isLoading || !flag) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-4 w-96" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div className="space-y-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/projects/${projectKey}/flags`)}
            className="-ml-2"
          >
            <ArrowLeft className="h-4 w-4 mr-1" /> Flags
          </Button>
          <h1 className="text-2xl font-semibold flex items-center gap-3">
            {flag.name}
            {flag.archived && (
              <Badge variant="outline" className="font-normal">
                <Archive className="h-3 w-3 mr-1" /> Archived
              </Badge>
            )}
          </h1>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="font-mono text-xs">
              {flag.key}
            </Badge>
            <Badge variant="outline" className="font-mono text-xs">
              {flag.kind}
            </Badge>
            {(flag.tags || []).map((t) => (
              <Badge key={t} variant="secondary" className="text-xs">
                {t}
              </Badge>
            ))}
          </div>
          {flag.description && (
            <p className="text-sm text-muted-foreground max-w-prose">{flag.description}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setSnippetOpen(true)}>
            <Code2 className="h-4 w-4 mr-1.5" />
            SDK snippet
          </Button>
          <Button
            variant="outline"
            onClick={() =>
              archiveFlag.mutate(
                { flagId: flag.id, archived: !flag.archived },
                {
                  onSuccess: () =>
                    toast.success(`${flag.key} ${flag.archived ? 'unarchived' : 'archived'}.`),
                },
              )
            }
          >
            <Archive className="h-4 w-4 mr-1" />
            {flag.archived ? 'Unarchive' : 'Archive'}
          </Button>
        </div>
      </div>

      <SdkSnippetDrawer
        open={snippetOpen}
        onOpenChange={setSnippetOpen}
        flagKey={flag.key}
        environmentKey={activeEnv?.key || 'production'}
      />

      {environments.length > 0 && (
        <Card className="px-2 py-1">
          <Tabs value={activeEnv?.key} onValueChange={setEnv}>
            <TabsList className="bg-transparent">
              {environments.map((env) => (
                <TabsTrigger
                  key={env.id}
                  value={env.key}
                  className={cn('font-mono', 'data-[state=active]:bg-muted')}
                >
                  <span
                    className="h-2 w-2 rounded-full mr-2"
                    style={{ background: env.color || '#94a3b8' }}
                  />
                  {env.key}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </Card>
      )}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="targeting">Targeting</TabsTrigger>
          <TabsTrigger value="variants">Variants</TabsTrigger>
          <TabsTrigger value="settings">Settings</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <TabsContent value="targeting" className="mt-4">
          {activeEnv && (
            <TargetingTab flag={flag} environment={activeEnv} projectKey={projectKey} />
          )}
        </TabsContent>
        <TabsContent value="variants" className="mt-4">
          <VariantsTab flag={flag} projectKey={projectKey} />
        </TabsContent>
        <TabsContent value="settings" className="mt-4">
          <SettingsTab flag={flag} projectKey={projectKey} />
        </TabsContent>
        <TabsContent value="history" className="mt-4">
          <HistoryTab flag={flag} />
        </TabsContent>
      </Tabs>

      {activeEnv && <AutoGraduateSection flag={flag} environment={activeEnv} />}
    </div>
  );
}
