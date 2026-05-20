import { useState, useRef } from 'react';
import { X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

export default function TagInput({ value = [], onChange, placeholder = 'Add tag…', className }) {
  const [input, setInput] = useState('');
  const ref = useRef(null);

  const add = (raw) => {
    const tags = raw
      .split(/[,\n]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .filter((t) => !value.includes(t));
    if (tags.length) onChange([...value, ...tags]);
    setInput('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (input.trim()) add(input);
    } else if (e.key === 'Backspace' && !input && value.length) {
      onChange(value.slice(0, -1));
    }
  };

  const handlePaste = (e) => {
    const text = e.clipboardData.getData('text');
    if (/[,\n]/.test(text)) {
      e.preventDefault();
      add(text);
    }
  };

  const remove = (tag) => onChange(value.filter((t) => t !== tag));

  return (
    <div
      className={cn(
        'flex flex-wrap gap-1.5 border rounded-md p-1.5 min-h-9 cursor-text bg-background',
        className,
      )}
      onClick={() => ref.current?.focus()}
    >
      {value.map((tag) => (
        <Badge key={tag} variant="secondary" className="gap-1 pr-1">
          <span>{tag}</span>
          <button
            type="button"
            className="hover:bg-muted rounded p-0.5"
            onClick={(e) => {
              e.stopPropagation();
              remove(tag);
            }}
            aria-label={`Remove ${tag}`}
          >
            <X className="h-3 w-3" />
          </button>
        </Badge>
      ))}
      <input
        ref={ref}
        className="flex-1 min-w-[120px] outline-none bg-transparent text-sm"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={handleKeyDown}
        onPaste={handlePaste}
        onBlur={() => input.trim() && add(input)}
        placeholder={value.length ? '' : placeholder}
      />
    </div>
  );
}
