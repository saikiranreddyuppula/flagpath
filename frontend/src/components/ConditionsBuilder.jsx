import { useState } from 'react';
import { format, parseISO, isValid as isValidDate } from 'date-fns';
import {
  Trash2,
  Plus,
  Check,
  X as XIcon,
  ChevronsUpDown,
  CalendarIcon,
} from 'lucide-react';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Calendar } from '@/components/ui/calendar';
import TagInput from './TagInput';
import { cn } from '@/lib/utils';

const PREDEFINED_ATTRIBUTES = [
  { name: 'userId', type: 'string' },
  { name: 'email', type: 'string' },
  { name: 'country', type: 'string' },
  { name: 'region', type: 'string' },
  { name: 'plan', type: 'string' },
  { name: 'role', type: 'string' },
  { name: 'orgId', type: 'string' },
  { name: 'appVersion', type: 'version' },
  { name: 'platform', type: 'string' },
  { name: 'deviceType', type: 'string' },
  { name: 'language', type: 'string' },
  { name: 'signupDate', type: 'date' },
  { name: 'loggedIn', type: 'bool' },
  { name: 'betaOptIn', type: 'bool' },
];

// `kind` controls value-control shape (multi-tag vs single field / segment).
// `inputType` selects the single-value control flavor (text/number/date/etc).
// `group` drives the picker section heading.
const OPERATORS = [
  { value: 'in', label: 'in', kind: 'multi', inputType: 'string', group: 'set' },
  { value: 'notIn', label: 'not in', kind: 'multi', inputType: 'string', group: 'set' },
  { value: 'inSegment', label: 'is in segment', kind: 'segment', group: 'set' },

  { value: 'equals', label: 'equals', kind: 'single', inputType: 'string', group: 'equality' },
  { value: 'notEquals', label: 'not equals', kind: 'single', inputType: 'string', group: 'equality' },

  { value: 'contains', label: 'contains', kind: 'single', inputType: 'string', group: 'text' },
  { value: 'notContains', label: 'does not contain', kind: 'single', inputType: 'string', group: 'text' },
  { value: 'startsWith', label: 'starts with', kind: 'single', inputType: 'string', group: 'text' },
  { value: 'endsWith', label: 'ends with', kind: 'single', inputType: 'string', group: 'text' },
  { value: 'matches', label: 'matches regex', kind: 'single', inputType: 'regex', group: 'text' },

  { value: 'gt', label: '>', kind: 'single', inputType: 'number', group: 'number' },
  { value: 'gte', label: '≥', kind: 'single', inputType: 'number', group: 'number' },
  { value: 'lt', label: '<', kind: 'single', inputType: 'number', group: 'number' },
  { value: 'lte', label: '≤', kind: 'single', inputType: 'number', group: 'number' },

  { value: 'before', label: 'before', kind: 'single', inputType: 'date', group: 'date' },
  { value: 'after', label: 'after', kind: 'single', inputType: 'date', group: 'date' },

  { value: 'semverGt', label: 'semver >', kind: 'single', inputType: 'semver', group: 'semver' },
  { value: 'semverLt', label: 'semver <', kind: 'single', inputType: 'semver', group: 'semver' },
  { value: 'semverEq', label: 'semver =', kind: 'single', inputType: 'semver', group: 'semver' },
];

const GROUP_LABELS = {
  set: 'Set',
  equality: 'Equality',
  text: 'Text',
  number: 'Number',
  date: 'Date',
  semver: 'Semver',
};

// `segment` is a meta-attribute referencing other segments; it's not in
// PREDEFINED_ATTRIBUTES, so we special-case it like a custom attr that only
// supports `inSegment`.
function attributeType(name) {
  if (name === 'segment') return 'segment';
  const known = PREDEFINED_ATTRIBUTES.find((a) => a.name === name);
  return known ? known.type : 'custom';
}

// Operators allowed for a given attribute type. Custom attrs see everything so
// users aren't blocked from advanced ops on attributes we don't know about.
function operatorsFor(attrName) {
  const type = attributeType(attrName);
  if (type === 'segment') {
    return OPERATORS.filter((o) => o.value === 'inSegment');
  }
  if (type === 'bool') {
    return OPERATORS.filter((o) => ['equals', 'notEquals'].includes(o.value));
  }
  if (type === 'date') {
    return OPERATORS.filter((o) =>
      ['equals', 'notEquals', 'before', 'after'].includes(o.value),
    );
  }
  if (type === 'version') {
    return OPERATORS.filter((o) =>
      ['equals', 'notEquals', 'in', 'notIn', 'semverGt', 'semverLt', 'semverEq'].includes(
        o.value,
      ),
    );
  }
  // string + custom: everything except `inSegment` (segment is only valid on
  // the `segment` meta-attribute, gated above).
  return OPERATORS.filter((o) => o.value !== 'inSegment');
}

function emptyCondition() {
  return { attribute: 'userId', op: 'in', values: [] };
}

function AttributePicker({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const choose = (name) => {
    onChange(name);
    setOpen(false);
    setSearch('');
  };

  const isCustom =
    value && !PREDEFINED_ATTRIBUTES.some((a) => a.name === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          className="w-44 justify-between font-mono text-sm"
          type="button"
        >
          <span className="truncate">{value || 'attribute'}</span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 p-0" align="start">
        <Command>
          <CommandInput
            placeholder="Search attribute…"
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            <CommandEmpty>No attribute found.</CommandEmpty>
            <CommandGroup heading="Common">
              {PREDEFINED_ATTRIBUTES.map((a) => (
                <CommandItem
                  key={a.name}
                  value={a.name}
                  onSelect={() => choose(a.name)}
                  className="font-mono"
                >
                  <span className="flex-1">{a.name}</span>
                  <span className="ml-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                    {a.type}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
            {search && !PREDEFINED_ATTRIBUTES.some((a) => a.name === search) && (
              <CommandGroup heading="Custom">
                <CommandItem value={search} onSelect={() => choose(search)}>
                  Use &quot;<span className="font-mono">{search}</span>&quot;
                </CommandItem>
              </CommandGroup>
            )}
            {isCustom && (
              <CommandGroup heading="Current">
                <CommandItem value={value} className="font-mono">
                  {value}
                </CommandItem>
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// Calendar emits a JS Date; we serialize to RFC3339 UTC midnight so the
// stored value round-trips through the backend's chrono::DateTime parser.
function dateToRfc3339(d) {
  if (!d) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}T00:00:00Z`;
}

function DatePickerInput({ value, onChange }) {
  const [open, setOpen] = useState(false);
  // Accept either RFC3339 or bare YYYY-MM-DD for backwards compatibility with
  // hand-edited rule JSON.
  let parsed = null;
  if (value) {
    const p = parseISO(value);
    if (isValidDate(p)) parsed = p;
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className={cn(
            'flex-1 min-w-0 justify-start font-normal',
            !parsed && 'text-muted-foreground',
          )}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {parsed ? format(parsed, 'PPP') : 'Pick a date'}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={parsed || undefined}
          onSelect={(d) => {
            onChange(d ? dateToRfc3339(d) : '');
            setOpen(false);
          }}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}

function ValueInput({ condition, onChange, availableSegments }) {
  const op = OPERATORS.find((o) => o.value === condition.op);
  const kind = op?.kind || 'single';
  const inputType = op?.inputType || 'string';

  if (kind === 'multi') {
    return (
      <TagInput
        value={condition.values || []}
        onChange={(values) => onChange({ ...condition, values })}
        placeholder="Add value…"
        className="flex-1 min-w-0"
      />
    );
  }

  if (kind === 'segment') {
    const segments = availableSegments || [];
    return (
      <Select
        value={(condition.values && condition.values[0]) || ''}
        onValueChange={(v) => onChange({ ...condition, values: [v] })}
      >
        <SelectTrigger className="flex-1 min-w-0">
          <SelectValue placeholder="Pick a segment" />
        </SelectTrigger>
        <SelectContent>
          {segments.length === 0 && (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              No segments yet
            </div>
          )}
          {segments.map((s) => (
            <SelectItem key={s.id || s.key} value={s.key} className="font-mono">
              {s.key}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  const v = (condition.values && condition.values[0]) || '';
  const setSingle = (next) => onChange({ ...condition, values: [next] });

  if (inputType === 'date') {
    return <DatePickerInput value={v} onChange={setSingle} />;
  }

  if (inputType === 'regex') {
    let valid = true;
    if (v) {
      try {
        // eslint-disable-next-line no-new
        new RegExp(v);
      } catch {
        valid = false;
      }
    }
    return (
      <div className="relative flex-1 min-w-0">
        <Input
          className={cn(
            'font-mono pr-7',
            v && !valid && 'border-destructive focus-visible:ring-destructive',
          )}
          value={v}
          placeholder="^pattern$"
          onChange={(e) => setSingle(e.target.value)}
          aria-invalid={v && !valid ? 'true' : undefined}
        />
        {v && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2">
            {valid ? (
              <Check className="h-4 w-4 text-emerald-500" />
            ) : (
              <XIcon className="h-4 w-4 text-destructive" />
            )}
          </span>
        )}
      </div>
    );
  }

  if (inputType === 'number') {
    return (
      <Input
        type="number"
        className="flex-1 min-w-0"
        value={v}
        placeholder="0"
        onChange={(e) => setSingle(e.target.value)}
      />
    );
  }

  if (inputType === 'semver') {
    // Allow optional leading `v` and partial versions (`1`, `1.2`) — the
    // backend's structural parser fills missing parts with 0.
    const semverOk = v === '' || /^v?[0-9]+(\.[0-9]+){0,2}([-+].*)?$/.test(v);
    return (
      <div className="relative flex-1 min-w-0">
        <Input
          className={cn(
            'font-mono pr-7',
            !semverOk && 'border-destructive focus-visible:ring-destructive',
          )}
          value={v}
          placeholder="1.2.3"
          pattern="^v?[0-9]+(\.[0-9]+){0,2}.*$"
          onChange={(e) => setSingle(e.target.value)}
          aria-invalid={!semverOk ? 'true' : undefined}
        />
        {v && (
          <span className="absolute right-2 top-1/2 -translate-y-1/2">
            {semverOk ? (
              <Check className="h-4 w-4 text-emerald-500" />
            ) : (
              <XIcon className="h-4 w-4 text-destructive" />
            )}
          </span>
        )}
      </div>
    );
  }

  return (
    <Input
      className="flex-1 min-w-0"
      value={v}
      placeholder="value"
      onChange={(e) => setSingle(e.target.value)}
    />
  );
}

// Default value shape when switching ops — multi resets to [], everything else
// to a single empty slot so the input renders an empty (not undefined) field.
function valuesForOp(op, prev) {
  const def = OPERATORS.find((o) => o.value === op);
  if (!def) return prev || [];
  if (def.kind === 'multi') {
    return Array.isArray(prev) ? prev : [];
  }
  return prev && prev.length > 0 ? [prev[0]] : [''];
}

export default function ConditionsBuilder({
  value = [],
  onChange,
  availableSegments = [],
  emptyLabel = 'No conditions — this rule matches everyone.',
  className,
}) {
  const update = (idx, next) => {
    const copy = [...value];
    copy[idx] = next;
    onChange(copy);
  };
  const remove = (idx) => onChange(value.filter((_, i) => i !== idx));
  const add = () => onChange([...value, emptyCondition()]);

  // When the attribute changes to a type that doesn't permit the current op,
  // fall back to the first operator allowed for the new type (preserves a
  // valid rule rather than silently keeping an unsupported op).
  const onAttributeChange = (idx, attr) => {
    const cond = value[idx];
    const allowed = operatorsFor(attr);
    const stillOk = allowed.some((o) => o.value === cond.op);
    const nextOp = stillOk ? cond.op : (allowed[0]?.value || 'equals');
    update(idx, {
      ...cond,
      attribute: attr,
      op: nextOp,
      values: stillOk ? cond.values : valuesForOp(nextOp, []),
    });
  };

  const onOpChange = (idx, op) => {
    const cond = value[idx];
    update(idx, { ...cond, op, values: valuesForOp(op, cond.values) });
  };

  return (
    <div className={cn('space-y-2', className)}>
      {value.length === 0 && (
        <div className="text-sm text-muted-foreground italic">{emptyLabel}</div>
      )}
      {value.map((cond, idx) => {
        const allowedOps = operatorsFor(cond.attribute);
        // Group operators for the picker, in the canonical order defined in
        // GROUP_LABELS so groups always appear in the same order.
        const groups = Object.keys(GROUP_LABELS)
          .map((g) => [g, allowedOps.filter((o) => o.group === g)])
          .filter(([, ops]) => ops.length > 0);
        return (
          <div key={idx} className="space-y-1">
            {idx > 0 && (
              <div className="text-xs uppercase tracking-wide text-muted-foreground pl-1">
                AND
              </div>
            )}
            <div className="flex items-start gap-2">
              <AttributePicker
                value={cond.attribute}
                onChange={(a) => onAttributeChange(idx, a)}
              />
              <Select
                value={cond.op}
                onValueChange={(op) => onOpChange(idx, op)}
              >
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {groups.map(([g, ops]) => (
                    <SelectGroup key={g}>
                      <SelectLabel>{GROUP_LABELS[g]}</SelectLabel>
                      {ops.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
              <ValueInput
                condition={cond}
                onChange={(next) => update(idx, next)}
                availableSegments={availableSegments}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => remove(idx)}
                aria-label="Remove condition"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          </div>
        );
      })}
      <div className="pt-1">
        <Button type="button" variant="ghost" size="sm" onClick={add}>
          <Plus className="h-4 w-4 mr-1" />
          Add condition
        </Button>
        {value.length > 1 && (
          <span className="ml-3 text-xs text-muted-foreground">
            ALL conditions must match
          </span>
        )}
      </div>
    </div>
  );
}
