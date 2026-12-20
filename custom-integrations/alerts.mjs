// Custom alerts: one status-widget card aggregating everything that needs a
// second look - service probes (media/automation/system), container health,
// indexer health (Prowlarr system health), drive SMART, volume usage.
// 2026-12-08 owner ask: "alerts was supposed to be a widget style like the
// status widgets" - widget alerts.notify now returns a `type: 'status'` card
// (schema per askvalet.dev/cards/status/: items {name, ok, detail, href,
// group, quiet}). With layout 'wall' healthy services render as icon tiles
// and only trouble gets words - matching the built-in status widgets.
// Groups map to the same Media / Automation / System sections the status
// integration uses, so the two cards read identically.
import { readFileSync } from 'node:fs';

export default ({ z, fmt, defineIntegration }) => defineIntegration({
  type: 'alerts',
  name: 'Alerts',
  config: z.object({
    docker: z.string().url().default('http://valet-dockerproxy:2375'),
    glances: z.string().url(),
    drives: z.string().default('/app/data/drives.json'),
    // service probes; href target for container/drive/storage rows
    admin: z.string().default('http://192.168.1.164'),
    prowlarr: z.object({
      url: z.string().url(),
      apiKey: z.string().min(8),
    }).optional(),
    notify: z.array(z.object({
      name: z.string(),
      url: z.string().url(),
      group: z.string().optional(),   // status-card section: Media / Automation / System
    })).default([]),
  }),
  create(cfg, ctx) {
    const widgets = {
      notify: {
        title: 'Alerts', icon: 'bell', interval: 60_000, card: 'status',
        async fetch() {
          const items = [];
          // status-card catalog requires items[].name (string); omitting it
          // fails card validation and the whole card renders the error instead
          const push = (name, ok, detail, href, extra) =>
            items.push({ name, ok, detail: detail || undefined, href, ...extra });

          // 1) service probes: media - automation - system. Any HTTP answer
          // below 500 counts as alive (401/404 still prove the port serves).
          await Promise.all(cfg.notify.map(async (t) => {
            try {
              const res = await ctx.http(t.url, { as: 'response' });
              const code = res.status ?? res.statusCode ?? null;
              if (code && code >= 500) push(t.name, false, `HTTP ${code}`, t.url, { group: t.group });
              else push(t.name, true, undefined, t.url, { group: t.group });
            } catch {
              push(t.name, false, 'unreachable', t.url, { group: t.group });
            }
          }));

          // 2) containers: not running (unless stopped-by-design = exited) or unhealthy
          try {
            const cs = await (await ctx.http(`${cfg.docker}/containers/json?all=1`, { as: 'response' })).json();
            for (const c of cs) {
              const name = String(c.Names?.[0] || c.Id || 'container').replace(/^\//, '');
              const st = c.State || '';
              const status = c.Status || '';
              if (st === 'running' && !/unhealthy/i.test(status)) continue;
              if (st === 'exited') continue;
              push(name, false, /unhealthy/i.test(status) ? 'container unhealthy' : `state: ${st}`, cfg.admin);
            }
          } catch {
            push('Containers', false, 'docker proxy unreachable', cfg.admin);
          }

          // 3) indexer health: Prowlarr /api/v1/health (the health LISTING route;
          // /api/v1/system/health 404s on this build, Prowlarr 1.37, verified 2026-12-08).
          if (cfg.prowlarr) {
            try {
              const url = `${cfg.prowlarr.url}/api/v1/health?apikey=${encodeURIComponent(cfg.prowlarr.apiKey)}`;
              const hs = await (await ctx.http(url, { as: 'response' })).json();
              for (const h of hs || []) {
                // UpdateCheck (and every health row) is counted: ok:false +
                // quiet keeps the row out of the hero questions but IN the
                // alert count/rings (owner: "bound to everything"). UpdateCheck
                // reads as NOTICE/warn ring, not DOWN.
                if (h.source === 'UpdateCheck') {
                  push(h.source || 'Prowlarr', false, h.message, cfg.prowlarr.url, { quiet: true });
                } else if (/error/i.test(h.type || '')) {
                  push(h.source || 'Prowlarr', false, h.message || h.type, cfg.prowlarr.url);
                } else {
                  push(h.source || 'Prowlarr', true, h.message || h.type, cfg.prowlarr.url, { quiet: true });
                }
              }
            } catch {
              push('Prowlarr', false, 'health endpoint unreachable', cfg.prowlarr.url);
            }
          }

          // 4) drives: SMART health + hot disk (same thresholds as nas.drives)
          try {
            const data = JSON.parse(readFileSync(cfg.drives, 'utf8'));
            for (const d of data.drives ?? []) {
              const who = d.model || d.dev;
              if (d.health && d.health !== 'PASSED') push(who, false, `SMART ${d.health}`, cfg.admin);
              else if (d.temp >= 55) push(who, false, `${d.temp}°C hot drive`, cfg.admin);
            }
          } catch { /* no SMART snapshot yet: not an alert */ }

          // 5) storage: /volume1 >= 90% (same meter source as nas.drives)
          try {
            const fs = await (await ctx.http(`${cfg.glances}/api/4/fs`, { as: 'response' })).json();
            const vol = fs.find((f) => f.mnt_point === '/volume1');
            if (vol) {
              const pct = vol.percent ?? Math.min(100, (vol.used / (vol.size || 1)) * 100);
              if (pct >= 90) push('Storage', false, `/volume1 ${Math.round(pct)}% full`, cfg.admin);
            }
          } catch { /* glances down: probes already flagged what matters */ }

          // compact widget (owner 2026-12-08: "why would i waste real estate and
          // time making massive fucking alerts"): a tile summary alongside the
          // full card keeps BOTH renders valid - small/wide/large draw the
          // summary tile/ring, medium/tall draw the status wall. pct drives the
          // ring fill (fraction of healthy checks), tone speaks at a glance.
          const trouble = items.filter((i) => i.ok === false);
          const names = trouble.map((i) => i.name).slice(0, 3);
          // 2026-12-09 owner ask ("can you combine the alerts"): ONE ring with
          // the trouble COUNT (green OK when nothing is wrong); hovering lists
          // the alerts. The menubar draws one ring per summary, so summaries
          // must stay absent - a single `summary` is exactly one combined
          // ring. Stock pop ceiling (bundle-verified): the tile pop renders
          // `marks` as a color bar-strip (one pill per item, tooltip = full
          // "name: detail"), `sub` = names line, `detail` = ONE truncated
          // text line. There is NO stock multi-row text listing in a pop
          // (that would need a bundle patch). The server history sampler
          // overwrites any numeric-valued summary with trend+every once it
          // has 3+ samples, and `every` + trend > 7 flips the pop to the
          // CHART renderer, which loses all of the above; carrying our own
          // `trend` (any length) makes the sampler's
          // `s.trend?.length ? s : {...}` keep s untouched forever, so the
          // pop stays a tile. Marks replace the sparkline in that tile.
          // PATCH 1 (owner-approved 2026-12-09): `waffle: true` is the
          // sentinel that flips the tile pop from the stock marks bar-strip
          // (rc: 7px pills, tooltip-only labels) to the patched text-row
          // renderer (rtTextRows: one truncating row per mark, tone dot +
          // label; stack/valet/patches/valet_ringtext.js).
          // Waffle is verified inert in every stock renderer when marks is
          // present; the menubar ring value path uses `ring??value`, so ring
          // must NOT be used as a sentinel (stack/valet/patches/valet_ringtext.js).
          const lines = trouble.map((i) => `${i.name}: ${i.detail || 'needs a look'}`);
          const marks = [
            ...trouble.map((i) => ({
              pct: 1,
              // quiet rows (UpdateCheck NOTICE) = amber, real outages = red
              tone: i.quiet ? 'warn' : 'bad',
              label: `${i.name}: ${i.detail || 'needs a look'}`,
            })),
            ...items.filter((i) => i.ok !== false).slice(0, 6).map((i) => ({ pct: 1, tone: 'good', label: i.name })),
          ];
          return {
            type: 'status', title: 'Alerts', icon: 'bell', layout: 'wall', items,
            summary: {
              label: 'Alerts',
              value: trouble.length ? String(trouble.length) : 'OK',
              sub: trouble.length
                ? `${names.join(', ')}${trouble.length > names.length ? ` +${trouble.length - names.length} more` : ''}`
                : 'All services healthy',
              detail: lines[0],
              trend: [trouble.length],
              marks,
              waffle: true,
              // UpdateCheck-style quiet rows = amber, real outages = red
              tone: trouble.some((i) => !i.quiet) ? 'bad' : trouble.length ? 'warn' : 'good',
              pct: items.length ? (items.length - trouble.length) / items.length : 1,
            },
          };
        },
      },
    };
    return { widgets };
  },
});
