import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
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

import { useUpdateFlag } from '@/lib/queries';
import { toastError } from '@/lib/toast-error';

function variantsToList(variants) {
  return Object.entries(variants || {}).map(([key, value]) => ({ key, value }));
}

function listToVariants(list) {
  const out = {};
  list.forEach((v) => {
    out[v.key] = v.value;
  });
  return out;
}

export default function VariantsTab({ flag, projectKey }) {
  const update = useUpdateFlag(projectKey);
  const [list, setList] = useState(variantsToList(flag.variants));
  const [defaultVariant, setDefaultVariant] = useState(flag.default_variant);
  const [renameConfirm, setRenameConfirm] = useState(null);

  useEffect(() => {
    setList(variantsToList(flag.variants));
    setDefaultVariant(flag.default_variant);
  }, [flag.variants, flag.default_variant]);

  const dirty =
    JSON.stringify(listToVariants(list)) !== JSON.stringify(flag.variants) ||
    defaultVariant !== flag.default_variant;

  const updateRow = (idx, next) => {
    const copy = [...list];
    copy[idx] = next;
    setList(copy);
  };

  const removeRow = (idx) => {
    const removed = list[idx];
    if (defaultVariant === removed.key) setDefaultVariant(list[0]?.key || '');
    setList(list.filter((_, i) => i !== idx));
  };

  const addRow = () => {
    const baseKey = `variant_${list.length + 1}`;
    const value =
      flag.kind === 'bool'
        ? false
        : flag.kind === 'number'
          ? 0
          : flag.kind === 'json'
            ? {}
            : '';
    setList([...list, { key: baseKey, value }]);
  };

  const valueEditor = (v, idx) => {
    if (flag.kind === 'bool') {
      return (
        <Switch
          checked={Boolean(v.value)}
          onCheckedChange={(checked) => updateRow(idx, { ...v, value: checked })}
        />
      );
    }
    if (flag.kind === 'number') {
      return (
        <Input
          type="number"
          value={v.value ?? 0}
          onChange={(e) => updateRow(idx, { ...v, value: Number(e.target.value) })}
        />
      );
    }
    if (flag.kind === 'json') {
      const text = (() => {
        try {
          return JSON.stringify(v.value, null, 2);
        } catch {
          return '';
        }
      })();
      let valid = true;
      let parsed = v.value;
      try {
        parsed = JSON.parse(text);
      } catch {
        valid = true;
      }
      return (
        <div className="space-y-1">
          <Textarea
            rows={4}
            className="font-mono text-xs"
            defaultValue={text}
            onBlur={(e) => {
              try {
                const next = JSON.parse(e.target.value);
                updateRow(idx, { ...v, value: next });
              } catch {
                valid = false;
                toast.error(`Invalid JSON for ${v.key}.`);
              }
            }}
          />
          {!valid && <span className="text-xs text-destructive">Invalid JSON</span>}
          <span className="text-xs text-muted-foreground">{parsed === undefined ? '' : ''}</span>
        </div>
      );
    }
    return (
      <Input
        value={String(v.value ?? '')}
        onChange={(e) => updateRow(idx, { ...v, value: e.target.value })}
      />
    );
  };

  const submit = async () => {
    const variants = listToVariants(list);
    try {
      await update.mutateAsync({
        flagId: flag.id,
        variants,
        default_variant: defaultVariant,
      });
      toast.success('Variants saved.');
    } catch (e) {
      toastError(e, { resource: 'variants', action: 'save variants' });
    }
  };

  const reset = () => {
    setList(variantsToList(flag.variants));
    setDefaultVariant(flag.default_variant);
  };

  const tryRenameConfirm = (idx, newKey) => {
    const old = list[idx]?.key;
    if (!old || old === newKey) return;
    setRenameConfirm({ idx, oldKey: old, newKey });
  };

  return (
    <Card className="p-5 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Variants</h2>
        <p className="text-sm text-muted-foreground">
          The values this flag can return. Type: <span className="font-mono">{flag.kind}</span>.
        </p>
      </div>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-1/4">Key</TableHead>
            <TableHead>Value</TableHead>
            <TableHead className="w-24">Default</TableHead>
            <TableHead className="w-12"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {list.map((v, idx) => (
            <TableRow key={idx}>
              <TableCell>
                <Input
                  className="font-mono"
                  value={v.key}
                  onChange={(e) => updateRow(idx, { ...v, key: e.target.value })}
                  onBlur={(e) => tryRenameConfirm(idx, e.target.value)}
                />
              </TableCell>
              <TableCell>{valueEditor(v, idx)}</TableCell>
              <TableCell>
                <RadioGroup
                  value={defaultVariant}
                  onValueChange={setDefaultVariant}
                  className="flex justify-center"
                >
                  <RadioGroupItem value={v.key} id={`default-${idx}`} />
                </RadioGroup>
              </TableCell>
              <TableCell>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={list.length <= 2}
                  onClick={() => removeRow(idx)}
                  aria-label={`Remove ${v.key}`}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={addRow}>
          <Plus className="h-4 w-4 mr-1" /> Add variant
        </Button>
        {dirty && (
          <>
            <span className="text-xs text-muted-foreground">Unsaved changes</span>
            <div className="flex-1" />
            <Button variant="ghost" onClick={reset} disabled={update.isPending}>
              Discard
            </Button>
            <Button onClick={submit} disabled={update.isPending}>
              {update.isPending ? 'Saving…' : 'Save variants'}
            </Button>
          </>
        )}
      </div>

      <AlertDialog
        open={Boolean(renameConfirm)}
        onOpenChange={(o) => !o && setRenameConfirm(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rename variant?</AlertDialogTitle>
            <AlertDialogDescription>
              Renaming{' '}
              <span className="font-mono">{renameConfirm?.oldKey}</span> to{' '}
              <span className="font-mono">{renameConfirm?.newKey}</span> may break rules in
              other environments that reference the old key. You will need to update them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (renameConfirm) {
                  updateRow(renameConfirm.idx, {
                    ...list[renameConfirm.idx],
                    key: renameConfirm.oldKey,
                  });
                }
              }}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (renameConfirm && defaultVariant === renameConfirm.oldKey) {
                  setDefaultVariant(renameConfirm.newKey);
                }
                setRenameConfirm(null);
              }}
            >
              Rename
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
