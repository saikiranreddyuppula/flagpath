import { useState, useEffect } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

export default function ChangeReasonDialog({
  open,
  onOpenChange,
  title = 'Describe this change',
  description = 'Briefly explain why you are making this change. The reason is recorded in the audit log.',
  diffSummary,
  onConfirm,
  isPending,
  confirmLabel = 'Save changes',
}) {
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!open) setReason('');
  }, [open]);

  const submit = () => {
    if (!reason.trim()) return;
    onConfirm(reason.trim());
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {diffSummary && (
          <div className="rounded-md border bg-muted/40 p-3 text-sm font-mono space-y-1 max-h-48 overflow-auto">
            {diffSummary}
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor="change-reason">Change reason (required)</Label>
          <Textarea
            id="change-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. enabling beta nav for enterprise customers"
            rows={3}
            autoFocus
          />
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!reason.trim() || isPending}>
            {isPending ? 'Saving…' : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
