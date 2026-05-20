import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useRejectPendingChange } from '@/lib/queries-admin';
import { toastError } from '@/lib/toast-error';

export default function RejectModal({ change, open, onOpenChange }) {
  const [reason, setReason] = useState('');
  const reject = useRejectPendingChange();

  useEffect(() => {
    if (!open) setReason('');
  }, [open]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!change?.id) return;
    try {
      await reject.mutateAsync({ id: change.id, reason: reason.trim() });
      toast.success('Rejected. The request is now closed.');
      onOpenChange(false);
    } catch (err) {
      toastError(err, { resource: 'pending change', action: 'reject this change' });
    }
  }

  const submitting = reject.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reject this change?</DialogTitle>
          <DialogDescription>
            The requester will see your reason. The original change will not be
            applied.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reject-reason">Reason</Label>
            <Textarea
              id="reject-reason"
              placeholder="Why is this being rejected?"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={4}
              required
              minLength={1}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={submitting || reason.trim().length === 0}
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-1 animate-spin" /> Rejecting…
                </>
              ) : (
                'Reject change'
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
