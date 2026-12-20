// appstore.web.js - valet showcase visual for the app catalogue
// (kind 'appstore'). Contract: /app/docs/integrations.md - mount(box, data)
// returns { update, destroy }, plain DOM, no build step.
// Data shape: { apps: [{name, blurb, url, server, qr (inline svg), stores, hint}],
//               links: [{name, blurb, url}] }
export default function mount(box, data) {
  const apps = (data && data.apps) || [];
  const links = (data && data.links) || [];
  const LINE = 'var(--muted-foreground, rgba(127,127,127,.45))';
  const MUT = 'var(--muted-foreground, rgba(127,127,127,.75))';
  const ACC = 'var(--primary, #3b82f6)';

  const esc = s =>
    String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function tile(a) {
    const open = a.url || a.server;
    const powered = (a.powered || [])
      .map(p => `<a href="${esc(p.href)}" target="_blank" rel="noopener" ` +
        `style="display:inline-block;padding:2px 8px;border:1px solid ${LINE};border-radius:7px;` +
        `color:${ACC};font-size:11px;text-decoration:none;white-space:nowrap;">${esc(p.name)}</a>` +
        ` <span style="opacity:.75;">${esc(p.desc)}</span>`)
      .join(' ');
    const poweredLine = powered
      ? `<div style="font-size:11px;color:${MUT};margin-top:6px;">Powered by ${powered}</div>` : '';
    const stores = (a.stores || [])
      .map(s => `<a href="${esc(s.href)}" target="_blank" rel="noopener" ` +
        `style="display:inline-block;margin:8px 8px 0 0;padding:3px 9px;` +
        `border:1px solid ${LINE};border-radius:7px;color:${ACC};` +
        `font-size:11px;text-decoration:none;">${esc(s.label)}</a>`)
      .join('');
    const hint = a.hint
      ? `<div style="font-size:11px;color:${MUT};margin-top:6px;">${esc(a.hint)}</div>` : '';
    // NOTE: the outer tile MUST be a <div>, not an <a>. Store pills are anchors,
    // and the HTML parser refuses nested <a>: it auto-closes the outer anchor at
    // the first pill, scattering QR and text into separate grid children
    // (rendered as 11 tiles / 6 QRs on the live tab, 2026-12-09).
    return `<div class="appstore-tile" ` +
      `style="display:flex;gap:14px;padding:14px;border:1px solid ${LINE};` +
      `border-radius:12px;color:inherit;align-items:flex-start;` +
      `background:rgba(127,127,127,.07);min-width:0;">` +
      `<a href="${esc(open)}" target="_blank" rel="noopener" class="appstore-qr" ` +
      `style="flex:0 0 96px;width:96px;height:96px;padding:6px;background:#fff;` +
      `border-radius:9px;box-sizing:border-box;">${a.qr || ''}</a>` +
      `<div style="min-width:0;">` +
      `<a href="${esc(open)}" target="_blank" rel="noopener" ` +
      `style="display:block;text-decoration:none;color:inherit;">` +
      `<div style="font-weight:600;font-size:14px;">${esc(a.name)}</div>` +
      `<div style="font-size:12px;color:${MUT};margin-top:2px;line-height:1.45;">${esc(a.blurb)}</div>` +
      `<code style="display:block;font-size:11px;opacity:.75;margin-top:6px;word-break:break-all;` +
      `font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${esc(a.server)}</code></a>` +
      `${poweredLine}${stores}${hint}</div></div>`;
  }

  // Owner 2026-12-13: link entries are compact CARDS in the same auto-fill
  // grid as the QR tiles, not full-width stacked rows ("why do they span the
  // fill row ... have the cards in a row"). Docs links stay pill buttons.
  function linkRow(l) {
    const docs = l.docs
      ? `<a href="${esc(l.docs)}" target="_blank" rel="noopener" ` +
        `style="display:inline-block;padding:2px 8px;border:1px solid ${LINE};border-radius:7px;` +
        `font-size:11px;color:${ACC};text-decoration:none;white-space:nowrap;">docs</a>` : '';
    return `<div class="appstore-row" ` +
      `style="display:flex;flex-direction:column;gap:4px;padding:12px 14px;` +
      `border:1px solid ${LINE};border-radius:12px;min-width:0;` +
      `background:rgba(127,127,127,.07);">` +
      `<a href="${esc(l.url)}" target="_blank" rel="noopener" ` +
      `style="text-decoration:none;color:inherit;font-weight:600;font-size:13px;">${esc(l.name)}</a>` +
      `<span style="font-size:12px;color:${MUT};line-height:1.45;">${esc(l.blurb)}</span>` +
      `<div style="display:flex;gap:8px;align-items:baseline;flex-wrap:wrap;margin-top:2px;">` +
      `<code style="font-size:11px;opacity:.75;font-family:ui-monospace,monospace;` +
      `word-break:break-all;">${esc(l.url)}</code>${docs}</div></div>`;
  }

  function render() {
    box.innerHTML =
      `<style>` +
      // auto-fill grid, not flex: a lone last-row flex item grows to full width
      // (ntfy did, owner 2026-12-09); grid columns keep every tile uniform.
      `.appstore-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));` +
      `gap:12px;align-content:start;}` +
      `.appstore-tile:hover,.appstore-row:hover{border-color:${ACC} !important;}` +
      `.appstore-tile svg{width:100% !important;height:100% !important;display:block;}` +
      `</style>` +
      `<div class="appstore-grid">` +
      `${apps.map(a => tile(a)).join('')}` +
      `${links.map(linkRow).join('')}</div>`;
  }

  render();
  return { update: render, destroy() { box.innerHTML = ''; } };
}
