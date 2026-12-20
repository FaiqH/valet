export default function mount(box, data) {
  const d = data || {};
  const mode = d.mode || 'kavita';
  const base = ((d.base) || '').replace(/\/+$/, '');
  const placeholder = d.placeholder || 'Search...';
  const hint = d.hint || '';
  const LINE = 'var(--muted-foreground, rgba(127,127,127,.45))';
  const MUT = 'var(--muted-foreground, rgba(127,127,127,.75))';

  const enc = encodeURIComponent;
  function target(v) {
    if (mode === 'kavita') {
      // Kavita SmartFilterHelper encoding (verified against /api/filter/encode + /api/filter/decode):
      // each statement double-encoded, statements joined by single-encoded U+FFFD (%EF%BF%BD).
      // field 21 = Format (Comic=1, Book=3), field 1 = SeriesName with comparison 7 (Matches).
      const parts = [];
      if (d.format) parts.push(`comparison=0¦field=21¦value=${d.format}`);
      parts.push(`comparison=7¦field=1¦value=${v}`);
      const stmts = parts.map(p => enc(enc(p))).join('%EF%BF%BD');
      return `${base}/all-series?entityType=Series&stmts=${stmts}&&limitTo=0&combination=0`;
    }
    if (mode === 'bindery') return `${base}/search?q=${enc(v)}`;
    if (mode === 'comicarr') return `${base}/search?q=${enc(v)}`;
    if (mode === 'lidarr') return `${base}/add/search?term=${enc(v)}`;
    if (mode === 'synthseek') return `${base}/search?q=${enc(v)}`;
    return base;
  }

  function render() {
    box.innerHTML =
      `<style>` +
      `.sbbox{display:flex;flex-direction:column;gap:10px;padding:4px 2px;}` +
      `.sbrow{display:flex;gap:8px;align-items:stretch;}` +
      `.sbrow input{flex:1;min-width:0;box-sizing:border-box;padding:9px 12px;font-size:13px;` +
      `border:1px solid ${LINE};border-radius:10px;background:rgba(127,127,127,.07);` +
      `color:inherit;outline:none;}` +
      `.sbrow input:focus{border-color:#007aff;}` +
      `.sbrow button{padding:9px 16px;font-size:13px;font-weight:600;border:none;` +
      `border-radius:10px;background:#007aff;color:#fff;cursor:pointer;white-space:nowrap;` +
      `-webkit-appearance:none;appearance:none;}` +
      `.sbrow button:hover{background:#0a84ff;}` +
      `.sbrow button:active{opacity:.7;}` +
      `.sbbox .sbhint{font-size:14px;color:${MUT};}` +
      `</style>` +
      `<div class="sbbox">` +
      `<div class="sbrow">` +
      `<input type="text" placeholder="${placeholder}" aria-label="${placeholder}">` +
      `<button type="button">Search</button>` +
      `</div>` +
      `<span class="sbhint">${hint}</span>` +
      `</div>`;
    const input = box.querySelector('input');
    const btn = box.querySelector('button');
    const go = () => {
      const v = input.value.trim();
      if (!v) return;
      window.open(target(v), '_blank', 'noopener');
    };
    btn.addEventListener('click', go);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  }

  render();
  return { update: render, destroy() { box.innerHTML = ''; } };
}
