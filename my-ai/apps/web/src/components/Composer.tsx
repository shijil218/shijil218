import { useRef, useState, type KeyboardEvent } from 'react';
import { ArrowUp } from 'lucide-react';

export function Composer({ onSend, disabled }: { onSend: (text: string) => void; disabled?: boolean }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);

  function submit() {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t); setText('');
    if (ref.current) ref.current.style.height = 'auto';
  }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
  }
  return (
    <div className="glass mx-auto flex w-full max-w-3xl items-end gap-2 rounded-3xl border border-zinc-300 p-2 shadow-xl focus-within:border-brand-500 dark:border-white/10">
      <textarea ref={ref} rows={1} value={text} aria-label="Message" placeholder="Message MY AI…" maxLength={32000}
        onChange={(e) => { setText(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 200) + 'px'; }}
        onKeyDown={onKey}
        className="max-h-52 flex-1 resize-none bg-transparent px-3 py-2 outline-none placeholder:opacity-50" />
      <button onClick={submit} disabled={!text.trim() || disabled} aria-label="Send message"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand-600 to-fuchsia-500 text-white transition disabled:opacity-30">
        <ArrowUp size={18} />
      </button>
    </div>
  );
}
