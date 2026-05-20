import { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function pad(n) {
  return String(n).padStart(2, '0');
}

function localDateInput(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function localTimeInput(d) {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const PRESETS = [
  {
    label: 'In 1 hour',
    compute: () => new Date(Date.now() + 60 * 60 * 1000),
  },
  {
    label: 'In 4 hours',
    compute: () => new Date(Date.now() + 4 * 60 * 60 * 1000),
  },
  {
    label: 'Tomorrow 09:00',
    compute: () => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d;
    },
  },
  {
    label: 'Next Monday 09:00',
    compute: () => {
      const d = new Date();
      const day = d.getDay();
      const offset = ((1 - day + 7) % 7) || 7;
      d.setDate(d.getDate() + offset);
      d.setHours(9, 0, 0, 0);
      return d;
    },
  },
];

export default function SchedulePicker({ open, onOpenChange, onConfirm, title = 'Schedule rollout' }) {
  const initial = new Date(Date.now() + 60 * 60 * 1000);
  const [date, setDate] = useState(localDateInput(initial));
  const [time, setTime] = useState(localTimeInput(initial));

  const applyPreset = (compute) => {
    const d = compute();
    setDate(localDateInput(d));
    setTime(localTimeInput(d));
  };

  const submit = () => {
    const [y, m, day] = date.split('-').map(Number);
    const [h, min] = time.split(':').map(Number);
    const d = new Date(y, m - 1, day, h, min, 0, 0);
    if (Number.isNaN(d.getTime())) return;
    onConfirm(d.toISOString());
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Pick when this change should be applied. Times are local to your browser.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <Button
              key={p.label}
              type="button"
              variant="outline"
              size="sm"
              onClick={() => applyPreset(p.compute)}
            >
              {p.label}
            </Button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="sched-date">Date</Label>
            <Input
              id="sched-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sched-time">Time</Label>
            <Input
              id="sched-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={submit}>Schedule</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
