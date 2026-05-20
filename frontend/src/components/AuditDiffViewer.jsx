import { useMemo } from 'react';
import { cn } from '@/lib/utils';

function isPlainObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((x, i) => deepEqual(x, b[i]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ak = Object.keys(a);
    const bk = Object.keys(b);
    if (ak.length !== bk.length) return false;
    return ak.every((k) => deepEqual(a[k], b[k]));
  }
  return false;
}

function fmtValue(v) {
  if (v === undefined) return '∅';
  if (v === null) return 'null';
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

function gatherKeys(before, after) {
  const keys = new Set();
  if (isPlainObject(before)) Object.keys(before).forEach((k) => keys.add(k));
  if (isPlainObject(after)) Object.keys(after).forEach((k) => keys.add(k));
  return Array.from(keys);
}

function classify(before, after, key) {
  const inBefore = isPlainObject(before) && key in before;
  const inAfter = isPlainObject(after) && key in after;
  if (inBefore && !inAfter) return 'removed';
  if (!inBefore && inAfter) return 'added';
  if (deepEqual(before?.[key], after?.[key])) return 'unchanged';
  return 'changed';
}

export default function AuditDiffViewer({ before, after, className }) {
  const sameShape = isPlainObject(before) && isPlainObject(after);
  const keys = useMemo(() => gatherKeys(before, after), [before, after]);

  if (!sameShape) {
    return (
      <div className={cn('grid grid-cols-1 md:grid-cols-2 gap-3', className)}>
        <div>
          <div className="text-xs font-medium text-muted-foreground mb-1">Before</div>
          <pre className="rounded-md border bg-muted p-3 text-[11px] font-mono overflow-x-auto">
            {fmtValue(before)}
          </pre>
        </div>
        <div>
          <div className="text-xs font-medium text-muted-foreground mb-1">After</div>
          <pre className="rounded-md border bg-muted p-3 text-[11px] font-mono overflow-x-auto">
            {fmtValue(after)}
          </pre>
        </div>
      </div>
    );
  }

  const changedKeys = keys.filter((k) => classify(before, after, k) !== 'unchanged');
  const unchangedKeys = keys.filter((k) => classify(before, after, k) === 'unchanged');

  return (
    <div className={cn('rounded-md border overflow-hidden', className)}>
      <div className="grid grid-cols-1 md:grid-cols-2 text-xs">
        <div className="bg-muted/60 border-b md:border-r px-3 py-2 font-medium">Before</div>
        <div className="bg-muted/60 border-b px-3 py-2 font-medium">After</div>

        {changedKeys.length === 0 && (
          <div className="md:col-span-2 px-3 py-6 text-center text-muted-foreground">
            No field-level differences.
          </div>
        )}

        {changedKeys.map((key) => {
          const kind = classify(before, after, key);
          const bv = before?.[key];
          const av = after?.[key];
          return (
            <DiffRow key={`changed-${key}`} keyName={key} kind={kind} before={bv} after={av} />
          );
        })}

        {unchangedKeys.length > 0 && (
          <details className="md:col-span-2 border-t">
            <summary className="cursor-pointer select-none px-3 py-2 text-muted-foreground hover:bg-muted/40">
              Unchanged fields ({unchangedKeys.length})
            </summary>
            <div className="grid grid-cols-1 md:grid-cols-2">
              {unchangedKeys.map((key) => (
                <DiffRow
                  key={`unchanged-${key}`}
                  keyName={key}
                  kind="unchanged"
                  before={before?.[key]}
                  after={after?.[key]}
                />
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

function DiffRow({ keyName, kind, before, after }) {
  const beforeBg =
    kind === 'changed' || kind === 'removed'
      ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/40'
      : 'bg-background';
  const afterBg =
    kind === 'changed' || kind === 'added'
      ? 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-900/40'
      : 'bg-background';

  return (
    <>
      <div className={cn('border-t md:border-r px-3 py-2', beforeBg)}>
        <div className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground mb-1">
          {keyName}
          {kind === 'removed' && (
            <span className="ml-2 text-red-600 dark:text-red-400">removed</span>
          )}
        </div>
        <pre className="text-[11px] font-mono whitespace-pre-wrap break-words">
          {kind === 'added' ? '—' : fmtValue(before)}
        </pre>
      </div>
      <div className={cn('border-t px-3 py-2', afterBg)}>
        <div className="font-mono text-[10px] uppercase tracking-wide text-muted-foreground mb-1">
          {keyName}
          {kind === 'added' && (
            <span className="ml-2 text-green-600 dark:text-green-400">added</span>
          )}
        </div>
        <pre className="text-[11px] font-mono whitespace-pre-wrap break-words">
          {kind === 'removed' ? '—' : fmtValue(after)}
        </pre>
      </div>
    </>
  );
}
