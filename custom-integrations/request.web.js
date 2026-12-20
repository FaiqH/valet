// request.web.js - web visual for the request box (kind 'request').
// Contract: mount(box, data) returns { update, destroy }; plain DOM, no build.
// data: { url } - Jellyseerr base URL. Submit opens <url>/search?query=...
export default function mount(box, data) {
  const base = ((data && data.url) || 'http://192.168.1.164:5055').replace(/\/+$/, '');
  const LINE = 'var(--muted-foreground, rgba(127,127,127,.45))';
  const MUT = 'var(--muted-foreground, rgba(127,127,127,.75))';
  const ACC = 'var(--primary, #3b82f6)';

  function render() {
    box.innerHTML =
      `<style>` +
      `.reqbox{display:flex;flex-direction:column;gap:10px;padding:4px 2px;}` +
      `.reqrow{display:flex;gap:8px;align-items:stretch;}` +
      `.reqrow input{flex:1;min-width:0;box-sizing:border-box;padding:9px 12px;font-size:13px;` +
      `border:1px solid ${LINE};border-radius:10px;background:rgba(127,127,127,.07);` +
      `color:inherit;outline:none;}` +
      `.reqrow input:focus{border-color:#007aff;}` +
      `.reqrow button{padding:9px 16px;font-size:13px;font-weight:600;border:none;` +
      `border-radius:10px;background:#007aff;color:#fff;cursor:pointer;white-space:nowrap;` +
      `-webkit-appearance:none;appearance:none;}` +
      `.reqrow button:hover{background:#0a84ff;}` +
      `.reqrow button:active{opacity:.7;}` +
      `.reqbox .reqhint{font-size:14px;color:${MUT};}` +
      `</style>` +
      `<div class="reqbox">` +
      `<div class="reqrow">` +
      `<input type="text" placeholder="Movie or show title..." aria-label="Title to request">` +
      `<button type="button">Search &amp; request</button>` +
      `</div>` +
      `<span class="reqhint">Opens Jellyseerr search - pick a title there to file the request.</span>` +
      `</div>`;

    const input = box.querySelector('input');
    const btn = box.querySelector('button');
    const go = () => {
      const v = input.value.trim();
      if (!v) return;
      window.open(`${base}/search?query=${encodeURIComponent(v)}`, '_blank', 'noopener');
    };
    btn.addEventListener('click', go);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  }

  render();
  return { update: render, destroy() { box.innerHTML = ''; } };
}
