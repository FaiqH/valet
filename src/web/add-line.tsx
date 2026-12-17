// The line at the foot of a list or controls card that takes words ("New task…"): Enter or its button runs the card's
// action with what was typed, through the same door as a button (`run`), so it's only drawn where a button would work.
// A line that takes a file too (`file`, as qBittorrent's takes a .torrent) has a button to pick one, and takes one
// dropped on it; the file goes in place of the words, read here and sent as base64.
import { Paperclip, Plus } from 'lucide-react';
import { useContext, useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { cn } from '@/lib/utils';
import { addOf, type AddField } from '../shared/cards.ts';
import type { RunAction } from './cards.tsx';
import { play } from './sound.ts';
import { Touch } from './touch.ts';

/** How long the words wait for their row before they're cleared anyway: a service can be slow to list what it was given. */
const LAND = 2500;

/** `rows` names what the card lists now: once it changes after a send, the new row is there and the words leave the line
 *  in the same moment, so they never seem to vanish before they've landed. A failure keeps them and says why. */
/** `lead`: the card is a checklist, so the button sits where its boxes do, an empty box with a plus, and new words start
 *  where the rest begin. */
export function AddLine({ add, run, rows, ruled, lead }: { add: AddField; run: RunAction; rows: string; ruled?: boolean; lead?: boolean }) {
  const { arg, max, fileMax } = addOf(add), touch = !!useContext(Touch), id = useId();
  const [text, setText] = useState(''), [phase, setPhase] = useState<'idle' | 'sending' | 'landing'>('idle'), [why, setWhy] = useState<string | null>(null);
  const [over, setOver] = useState(false), [fileName, setFileName] = useState<string | null>(null);
  const sent = useRef(rows), timer = useRef<ReturnType<typeof setTimeout>>(undefined), box = useRef<HTMLInputElement>(null), picker = useRef<HTMLInputElement>(null);
  const landed = () => { clearTimeout(timer.current); setText(''); setFileName(null); setPhase('idle'); };
  useEffect(() => { if (phase === 'landing' && rows !== sent.current) landed(); }, [rows, phase]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const words = text.trim(), busy = phase !== 'idle';
  const send = async () => {
    if (!words || busy) return;
    if (words.length > max) { setWhy(`That's over ${max} characters`); play('no'); return; }
    setPhase('sending'); setWhy(null); sent.current = rows;
    try {
      await run(add.action, { ...add.args, [arg]: words });
      play('done'); setPhase('landing'); timer.current = setTimeout(landed, LAND);
    } catch (e) {
      play('no'); setPhase('idle'); setWhy((e as Error).message || "Couldn't add that");
    }
  };
  const sendFile = async (f: File) => {
    if (!add.file || busy) return;
    if (f.size > fileMax) { setWhy(`That file is over ${Math.round(fileMax / 2 ** 20 * 10) / 10} MB`); play('no'); return; }
    if (!f.size) { setWhy('That file is empty'); play('no'); return; }
    setPhase('sending'); setWhy(null); setFileName(f.name); sent.current = rows;
    try {
      const data = await new Promise<string>((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
        r.onerror = () => no(new Error("Couldn't read that file"));
        r.readAsDataURL(f);
      });
      await run(add.action, { ...add.args, [add.file.arg]: { name: f.name, data } });
      play('done'); setPhase('landing'); timer.current = setTimeout(landed, LAND);
    } catch (e) {
      play('no'); setPhase('idle'); setFileName(null); setWhy((e as Error).message || "Couldn't add that");
    }
  };
  const dropped = (e: DragEvent) => {
    if (!add.file || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault(); setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void sendFile(f);
  };
  const ready = !!words && !busy;
  const spin = <span className="size-3 animate-spin rounded-full border-[1.5px] border-current border-t-transparent" />;
  const button = lead
    // a box like the rows' own, dashed until there's something to add; the row's height gives a finger room around it
    ? <button type="submit" aria-label={add.placeholder.replace(/…$|\.\.\.$/, '') || 'Add'} disabled={!ready}
        className={cn('press grid size-5 shrink-0 place-items-center rounded-[6px] border-[1.5px] transition-[background-color,border-color,color] duration-(--dur-press) disabled:cursor-default',
          ready ? 'border-foreground bg-foreground text-(--card-tint)' : 'border-dashed border-foreground/30 text-muted-foreground')}>
        {busy ? spin : <Plus className="size-3.5" strokeWidth={2.5} />}
      </button>
    : <button type="submit" aria-label={add.placeholder.replace(/…$|\.\.\.$/, '') || 'Add'} disabled={!words || busy}
          className={cn('press grid shrink-0 place-items-center rounded-full transition-colors duration-(--dur-press) disabled:cursor-default', touch ? 'size-11' : 'size-8',
            words && !busy ? 'bg-foreground text-(--card-tint)' : 'bg-fill-1 text-muted-foreground')}>
          {busy ? spin : <Plus className="size-icon" />}
        </button>;
  const attach = add.file && (
    <>
      <input ref={picker} type="file" accept={add.file.accept} className="hidden" tabIndex={-1}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void sendFile(f); }} />
      <button type="button" aria-label="Choose a file" title="Choose a file, or drop one here" disabled={busy} onClick={() => picker.current?.click()}
        className={cn('press grid shrink-0 place-items-center rounded-full text-muted-foreground transition-colors duration-(--dur-press) hover:text-foreground disabled:cursor-default', touch ? 'size-11' : 'size-8')}>
        <Paperclip className="size-icon" />
      </button>
    </>
  );
  return (
    <div className={cn(ruled && 'border-t', 'add-line')}
      onDragOver={add.file ? e => { if ([...e.dataTransfer.types].includes('Files') && !busy) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); } } : undefined}
      onDragLeave={add.file ? e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); } : undefined}
      onDrop={add.file ? dropped : undefined}>
      <form className={cn('-mx-2 flex min-w-0 items-center gap-3 rounded-control px-2 transition-colors duration-(--dur-press) focus-within:bg-fill-1', touch ? 'min-h-14' : 'min-h-12',
          over && 'bg-fill-1 outline-dashed outline-[1.5px] -outline-offset-[1.5px] outline-foreground/30')}
        onSubmit={e => { e.preventDefault(); void send(); }}>
        <label htmlFor={id} className="sr-only">{add.placeholder}</label>
        {lead && button}
        {/* read-only rather than disabled while it sends: a disabled field loses focus, and a phone would drop its keyboard */}
        <input id={id} ref={box} value={fileName ?? text} readOnly={busy} aria-busy={busy || undefined} maxLength={max} placeholder={over ? 'Drop it to add it' : add.placeholder}
          aria-invalid={why ? true : undefined} aria-describedby={why ? `${id}-why` : undefined}
          enterKeyHint="done" autoComplete="off" autoCorrect={add.link ? 'off' : 'on'} autoCapitalize={add.link ? 'none' : 'sentences'} spellCheck={!add.link} inputMode={add.link ? 'url' : undefined}
          onChange={e => { setText(e.target.value); if (why) setWhy(null); }}
          onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!busy) setText(''); setWhy(null); box.current?.blur(); } }}
          className={cn('h-10 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground [@media(pointer:fine)]:text-item', busy && 'text-muted-foreground', touch && 'text-title')} />
        {attach}
        {!lead && button}
      </form>
      {why && <p id={`${id}-why`} role="alert" className="pb-2 text-meta text-bad">{why}</p>}
    </div>
  );
}
