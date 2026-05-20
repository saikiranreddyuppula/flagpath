import { useEffect, useState } from 'react';
import { Copy, AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { useNavigate } from 'react-router-dom';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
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

import TagInput from '@/components/TagInput';
import PrerequisitesEditor from '@/components/PrerequisitesEditor';
import ChangeReasonDialog from '@/components/ChangeReasonDialog';

import { useFlags, useUpdateFlag, useArchiveFlag, useDeleteFlag } from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

export default function SettingsTab({ flag, projectKey }) {
  const navigate = useNavigate();
  const update = useUpdateFlag(projectKey);
  const archive = useArchiveFlag(projectKey);
  const del = useDeleteFlag(projectKey);
  const { data: flagsData } = useFlags(projectKey);

  const [name, setName] = useState(flag.name);
  const [description, setDescription] = useState(flag.description || '');
  const [tags, setTags] = useState(flag.tags || []);
  const [clientVisible, setClientVisible] = useState(Boolean(flag.client_visible));
  const [prerequisites, setPrerequisites] = useState(flag.prerequisites || []);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [archiveConfirm, setArchiveConfirm] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  useEffect(() => {
    setName(flag.name);
    setDescription(flag.description || '');
    setTags(flag.tags || []);
    setClientVisible(Boolean(flag.client_visible));
    setPrerequisites(flag.prerequisites || []);
  }, [flag]);

  const dirty =
    name !== flag.name ||
    description !== (flag.description || '') ||
    JSON.stringify(tags) !== JSON.stringify(flag.tags || []) ||
    clientVisible !== Boolean(flag.client_visible) ||
    JSON.stringify(prerequisites) !== JSON.stringify(flag.prerequisites || []);

  const targetingAffecting =
    JSON.stringify(prerequisites) !== JSON.stringify(flag.prerequisites || []) ||
    clientVisible !== Boolean(flag.client_visible);

  const submit = async (changeReason) => {
    try {
      await update.mutateAsync({
        flagId: flag.id,
        name,
        description,
        tags,
        client_visible: clientVisible,
        prerequisites,
        ...(changeReason ? { change_reason: changeReason } : {}),
      });
      toast.success('Settings saved.');
      setReasonOpen(false);
    } catch (e) {
      toastError(e, { resource: 'flag', action: 'save flag settings' });
    }
  };

  const handleSave = () => {
    if (targetingAffecting) {
      setReasonOpen(true);
    } else {
      submit();
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-5 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="settings-name">Name</Label>
          <Input
            id="settings-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="settings-key">Key</Label>
          <div className="flex gap-2">
            <Input id="settings-key" value={flag.key} readOnly className="font-mono" />
            <Button
              variant="outline"
              size="icon"
              onClick={() =>
                navigator.clipboard.writeText(flag.key).then(() => toast.success('Copied.'))
              }
            >
              <Copy className="h-4 w-4" />
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Keys can&apos;t be changed.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="settings-desc">Description</Label>
          <Textarea
            id="settings-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label>Tags</Label>
          <TagInput value={tags} onChange={setTags} />
        </div>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-medium">Client visible</div>
            <p className="text-xs text-muted-foreground">
              Expose this flag to client SDKs (browser/mobile). Server-side keys always see it.
            </p>
          </div>
          <Switch checked={clientVisible} onCheckedChange={setClientVisible} />
        </div>
        <div className="space-y-2">
          <Label>Prerequisites</Label>
          <p className="text-xs text-muted-foreground">
            This flag only evaluates after these flags serve the chosen variants.
          </p>
          <PrerequisitesEditor
            value={prerequisites}
            onChange={setPrerequisites}
            availableFlags={flagsData?.items || []}
            currentFlagKey={flag.key}
          />
        </div>
        {dirty && (
          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="ghost"
              onClick={() => {
                setName(flag.name);
                setDescription(flag.description || '');
                setTags(flag.tags || []);
                setClientVisible(Boolean(flag.client_visible));
                setPrerequisites(flag.prerequisites || []);
              }}
              disabled={update.isPending}
            >
              Discard
            </Button>
            <Button onClick={handleSave} disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        )}
      </Card>

      <Card className="p-5 space-y-3 border-destructive/40">
        <h3 className="text-sm font-semibold text-destructive flex items-center gap-2">
          <AlertTriangle className="h-4 w-4" />
          Danger zone
        </h3>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm">Archive flag</div>
            <p className="text-xs text-muted-foreground">
              Stops being served by SDKs. Reversible.
            </p>
          </div>
          <Button variant="outline" onClick={() => setArchiveConfirm(true)}>
            {flag.archived ? 'Unarchive' : 'Archive'}
          </Button>
        </div>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm">Delete flag</div>
            <p className="text-xs text-muted-foreground">
              Removes this flag from every environment. Can&apos;t be undone.
            </p>
          </div>
          <Button variant="destructive" onClick={() => setDeleteConfirm(true)}>
            Delete flag
          </Button>
        </div>
      </Card>

      <ChangeReasonDialog
        open={reasonOpen}
        onOpenChange={setReasonOpen}
        title="Describe this change"
        description="Prerequisites and client visibility affect how the flag evaluates. Record a reason."
        onConfirm={submit}
        isPending={update.isPending}
      />

      <AlertDialog open={archiveConfirm} onOpenChange={setArchiveConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {flag.archived ? 'Unarchive this flag?' : 'Archive this flag?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {flag.archived
                ? 'The flag will resume being served by SDKs.'
                : 'Archived flags stop being served by SDKs but stay in your history. You can unarchive any time.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() =>
                archive.mutate(
                  { flagId: flag.id, archived: !flag.archived },
                  {
                    onSuccess: () => {
                      toast.success(`${flag.key} ${flag.archived ? 'unarchived' : 'archived'}.`);
                      setArchiveConfirm(false);
                    },
                  },
                )
              }
            >
              {flag.archived ? 'Unarchive' : 'Archive'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleteConfirm} onOpenChange={setDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this flag?</AlertDialogTitle>
            <AlertDialogDescription>
              &quot;{flag.name}&quot; will be removed from every environment. SDKs requesting this
              key will get a &quot;flag not found&quot; reason. This can&apos;t be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() =>
                del.mutate(
                  { flagId: flag.id },
                  {
                    onSuccess: () => {
                      toast.success(`${flag.key} deleted.`);
                      navigate(`/projects/${projectKey}/flags`);
                    },
                  },
                )
              }
            >
              Delete flag
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
