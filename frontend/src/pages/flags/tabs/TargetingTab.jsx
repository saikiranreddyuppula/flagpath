import { useEffect, useMemo, useState } from 'react';
import { Plus, Save, Calendar, ChevronDown, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  DndContext,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

import RuleEditor from '@/components/RuleEditor';
import IndividualTargetsSection from '@/components/IndividualTargetsSection';
import ChangeReasonDialog from '@/components/ChangeReasonDialog';
import PendingChangeBadge from '@/components/PendingChangeBadge';
import SchedulePicker from '@/components/SchedulePicker';

import {
  usePatchTargeting,
  useToggleFlag,
  useScheduleRollout,
  useSegments,
  usePendingChanges,
  useApprovePendingChange,
  useRejectPendingChange,
} from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

function newRuleId() {
  return `r_${Math.random().toString(36).slice(2, 10)}`;
}

function emptyRule(variantKey) {
  return {
    id: newRuleId(),
    description: '',
    conditions: [],
    rollout: { variant: variantKey || '' },
  };
}

function diffSummary(oldRules, newRules) {
  const added = newRules.filter((r) => !oldRules.find((o) => o.id === r.id)).length;
  const removed = oldRules.filter((r) => !newRules.find((n) => n.id === r.id)).length;
  const changed = newRules.filter((r) => {
    const o = oldRules.find((x) => x.id === r.id);
    if (!o) return false;
    return JSON.stringify(o) !== JSON.stringify(r);
  }).length;
  return { added, removed, changed };
}

export default function TargetingTab({ flag, environment, projectKey }) {
  const stateForEnv = flag.states?.[environment.key] || {};
  const variantKeys = Object.keys(flag.variants || {});

  const initialRules = useMemo(() => stateForEnv.rules || [], [stateForEnv.rules]);
  const initialDefault = stateForEnv.default_variant_override ?? null;

  const [rules, setRules] = useState(initialRules);
  const [defaultOverride, setDefaultOverride] = useState(initialDefault);
  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [togglePromptOpen, setTogglePromptOpen] = useState(false);
  const [pendingToggle, setPendingToggle] = useState(null);
  const [discardConfirm, setDiscardConfirm] = useState(false);

  useEffect(() => {
    setRules(initialRules);
    setDefaultOverride(initialDefault);
  }, [initialRules, initialDefault, environment.key]);

  const { data: segData } = useSegments(projectKey);
  const segments = segData?.items || [];
  const { data: pendingData } = usePendingChanges(environment.id);
  const pendingChanges = (pendingData?.items || []).filter(
    (p) => p.flag_id === flag.id,
  );
  const approveMut = useApprovePendingChange();
  const rejectMut = useRejectPendingChange();

  const patch = usePatchTargeting(projectKey);
  const toggle = useToggleFlag(projectKey);
  const schedule = useScheduleRollout();

  const visibleRules = rules.filter((r) => !r.targetIndividual);
  const setVisibleRules = (next) => {
    const individuals = rules.filter((r) => r.targetIndividual);
    setRules([...individuals, ...next]);
  };

  const addRule = () => {
    setVisibleRules([...visibleRules, emptyRule(variantKeys[0])]);
  };

  const updateRule = (idx, next) => {
    const copy = [...visibleRules];
    copy[idx] = next;
    setVisibleRules(copy);
  };

  const deleteRule = (idx) => {
    setVisibleRules(visibleRules.filter((_, i) => i !== idx));
  };

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const handleDragEnd = (event) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = visibleRules.findIndex((r) => r.id === active.id);
    const newIndex = visibleRules.findIndex((r) => r.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    setVisibleRules(arrayMove(visibleRules, oldIndex, newIndex));
  };

  const dirty =
    JSON.stringify(rules) !== JSON.stringify(initialRules) ||
    defaultOverride !== initialDefault;

  const requiresApproval = environment.require_approval;
  const summary = diffSummary(initialRules, rules);

  const triggerSave = () => setSavePromptOpen(true);

  const doSave = async (changeReason) => {
    try {
      await patch.mutateAsync({
        flagId: flag.id,
        environmentId: environment.id,
        defaultVariantOverride: defaultOverride,
        rules,
        changeReason,
      });
      toast.success(`Saved targeting for ${environment.key}.`);
      setSavePromptOpen(false);
    } catch (e) {
      toastError(e, { resource: 'targeting', action: 'save targeting rules' });
    }
  };

  const discard = () => {
    setRules(initialRules);
    setDefaultOverride(initialDefault);
    setDiscardConfirm(false);
  };

  const handleEnabledChange = (next) => {
    setPendingToggle(next);
    setTogglePromptOpen(true);
  };

  const doToggle = async (changeReason) => {
    try {
      await toggle.mutateAsync({
        flagId: flag.id,
        environmentId: environment.id,
        enabled: pendingToggle,
        changeReason,
      });
      toast.success(`${flag.key} turned ${pendingToggle ? 'on' : 'off'} in ${environment.key}.`);
      setTogglePromptOpen(false);
      setPendingToggle(null);
    } catch (e) {
      toastError(e, { resource: 'flag', action: 'toggle this flag' });
    }
  };

  const handleSchedule = async (scheduledFor) => {
    try {
      await schedule.mutateAsync({
        flag_id: flag.id,
        environment_id: environment.id,
        scheduled_for: scheduledFor,
        action: 'targeting',
        payload: {
          default_variant_override: defaultOverride,
          rules,
        },
      });
      toast.success('Scheduled.');
      setScheduleOpen(false);
    } catch (e) {
      toastError(e, { resource: 'scheduled rollout', action: 'schedule this rollout' });
    }
  };

  return (
    <div className="space-y-4 pb-24">
      <Card className="p-4 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <span
            className="h-3 w-3 rounded-full"
            style={{ background: environment.color || '#94a3b8' }}
          />
          <div>
            <div className="text-sm font-medium">
              {environment.name || environment.key}
            </div>
            <div className="text-xs text-muted-foreground font-mono">
              {environment.key}
              {requiresApproval && (
                <Badge variant="outline" className="ml-2 text-[10px]">
                  approval required
                </Badge>
              )}
            </div>
          </div>
          {pendingChanges.length > 0 && (
            <PendingChangeBadge count={pendingChanges.length} />
          )}
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm">Enabled in {environment.key}</span>
          <Switch
            checked={Boolean(stateForEnv.enabled)}
            onCheckedChange={handleEnabledChange}
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Calendar className="h-4 w-4 mr-1" />
                Schedule
                <ChevronDown className="h-3.5 w-3.5 ml-1" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setScheduleOpen(true)}>
                Schedule current changes…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </Card>

      <Card className="p-4 space-y-2">
        <div className="text-sm font-medium">Default variant</div>
        <p className="text-xs text-muted-foreground">
          Served when no rule below matches. Defaults to the flag-level default ({flag.default_variant}).
        </p>
        <Select
          value={defaultOverride ?? '__inherit__'}
          onValueChange={(v) => setDefaultOverride(v === '__inherit__' ? null : v)}
        >
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__inherit__">
              Inherit ({flag.default_variant})
            </SelectItem>
            {variantKeys.map((k) => (
              <SelectItem key={k} value={k} className="font-mono">
                {k}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Card>

      <IndividualTargetsSection
        variants={flag.variants || {}}
        rules={rules}
        onChange={setRules}
      />

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">Rules</h3>
          <span className="text-xs text-muted-foreground">
            Evaluated top-to-bottom; first match wins.
          </span>
        </div>

        {visibleRules.length === 0 && (
          <Card className="p-8 border-dashed text-center space-y-3">
            <p className="text-sm text-muted-foreground">
              No targeting rules yet. Everyone gets the default rollout.
            </p>
            <Button onClick={addRule}>
              <Plus className="h-4 w-4 mr-1" /> Add your first rule
            </Button>
          </Card>
        )}

        {visibleRules.length > 0 && (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={visibleRules.map((r) => r.id)}
              strategy={verticalListSortingStrategy}
            >
              <div className="space-y-3">
                {visibleRules.map((rule, idx) => (
                  <RuleEditor
                    key={rule.id}
                    rule={rule}
                    index={idx}
                    variants={flag.variants || {}}
                    availableSegments={segments}
                    onChange={(next) => updateRule(idx, next)}
                    onDelete={() => deleteRule(idx)}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}

        {visibleRules.length > 0 && (
          <Button variant="outline" onClick={addRule}>
            <Plus className="h-4 w-4 mr-1" /> Add rule
          </Button>
        )}
      </div>

      {pendingChanges.length > 0 && (
        <Card className="p-4 space-y-2">
          <h3 className="text-sm font-semibold">
            Pending changes ({pendingChanges.length})
          </h3>
          {pendingChanges.map((p) => (
            <div
              key={p.id}
              className="flex items-center justify-between border rounded-md p-2 text-sm"
            >
              <div className="space-y-0.5">
                <div className="font-mono text-xs">{p.action}</div>
                <div className="text-xs text-muted-foreground">
                  Requested {p.created_at}
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    rejectMut.mutate(
                      { id: p.id, reason: 'rejected from UI' },
                      { onSuccess: () => toast.success('Rejected.') },
                    )
                  }
                >
                  Reject
                </Button>
                <Button
                  size="sm"
                  onClick={() =>
                    approveMut.mutate(
                      { id: p.id },
                      { onSuccess: () => toast.success('Approved — changes are live.') },
                    )
                  }
                >
                  Approve
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      {patch.error && (
        <Alert variant="destructive">
          <AlertDescription>{patch.error.message}</AlertDescription>
        </Alert>
      )}

      {dirty && (
        <div className="fixed bottom-0 inset-x-0 z-30 border-t bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="max-w-screen-2xl mx-auto px-6 py-3 flex items-center justify-between gap-4">
            <div className="text-sm">
              Unsaved changes —{' '}
              <span className="text-muted-foreground">
                +{summary.added} new · ~{summary.changed} edited · −{summary.removed} removed
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                onClick={() => setDiscardConfirm(true)}
                disabled={patch.isPending}
              >
                <X className="h-4 w-4 mr-1" /> Discard
              </Button>
              <Button onClick={triggerSave} disabled={patch.isPending}>
                <Save className="h-4 w-4 mr-1" />
                {requiresApproval ? 'Submit for approval' : 'Save changes'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <ChangeReasonDialog
        open={savePromptOpen}
        onOpenChange={setSavePromptOpen}
        title={requiresApproval ? 'Submit for approval' : 'Save targeting changes'}
        description={
          requiresApproval
            ? 'This environment requires approval. Describe the change so a reviewer can decide.'
            : 'Briefly describe this change. The reason is stored in the audit log.'
        }
        diffSummary={
          <>
            <div>+ {summary.added} new rule(s)</div>
            <div>~ {summary.changed} updated rule(s)</div>
            <div>- {summary.removed} removed rule(s)</div>
            {defaultOverride !== initialDefault && (
              <div>default → {defaultOverride ?? `inherit (${flag.default_variant})`}</div>
            )}
          </>
        }
        onConfirm={doSave}
        isPending={patch.isPending}
        confirmLabel={requiresApproval ? 'Submit' : 'Save'}
      />

      <ChangeReasonDialog
        open={togglePromptOpen}
        onOpenChange={(o) => {
          setTogglePromptOpen(o);
          if (!o) setPendingToggle(null);
        }}
        title={`${pendingToggle ? 'Enable' : 'Disable'} flag in ${environment.key}`}
        description="Briefly describe why you're changing the flag's enabled state."
        onConfirm={doToggle}
        isPending={toggle.isPending}
        confirmLabel={pendingToggle ? 'Enable' : 'Disable'}
      />

      <SchedulePicker
        open={scheduleOpen}
        onOpenChange={setScheduleOpen}
        onConfirm={handleSchedule}
      />

      <AlertDialog open={discardConfirm} onOpenChange={setDiscardConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Your edits will be reverted to the saved version.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={discard}>Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
