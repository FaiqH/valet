// UPS card for the System tab + "ups.battery" menubar ring (owner ask
// 2026-12-10: same pattern as mullvad.mjs, ring placed after storage /
// glances.tiles, before mullvad.vpn).
//
// Data: scripts/ups_snapshot.sh in the valet-sensors container polls NUT
// (upsc ups@<nas>, served by the "nut" stack container) every 10 min and
// writes /app/data/ups.json. present:false or a stale snapshot shows the
// waiting state below.
// Reads local file like nas.mjs does (readFileSync works in the plugin
// runtime; no ctx.http needed for a mounted file).
import { readFileSync } from 'node:fs';

export default ({ z, defineIntegration }) =>
  defineIntegration({
    type: 'ups',
    name: 'UPS battery',
    config: z.object({
      file: z.string().default('/app/data/ups.json'),
    }),
    create(cfg, ctx) {
      // 25 min: two missed 10-min sensor cycles before the ring calls
      // the snapshot stale and drops back to "No data".
      const STALE_MS = 25 * 60_000;
      const fmtMin = (s) => Math.round(Number(s) / 60);

      return {
        widgets: {
          battery: {
            title: 'UPS', interval: 60_000, card: 'stats',
            async fetch() {
              let d = null;
              try { d = JSON.parse(readFileSync(cfg.file, 'utf8')); } catch { /* waiting */ }
              const fresh = d && d.generated && (Date.now() - Date.parse(d.generated) < STALE_MS);
              const st = fresh && d.present ? String(d.status || '') : '';
              if (!st) {
                const sub = fresh ? 'No UPS data (NUT not serving)' : 'UPS snapshot stale';
                // owner rule 2026-12-10: rings carry FULL solid state color
                // (pct:1 fills the whole arc). Not connected = solid RED,
                // on-battery = amber, low battery = red, healthy = green.
                return {
                  type: 'stats', title: 'UPS', icon: 'battery',
                  items: [{ label: 'UPS', value: '—', sub, tone: 'warn' }],
                  summary: { label: 'UPS', icon: 'battery', value: 'No UPS', sub, tone: 'bad', pct: 1 },
                };
              }
              const onBattery = /\b(OB|DISCHRG)\b/.test(st);
              const lowBattery = /\bLB\b/.test(st);
              const charge = d.charge != null ? Math.round(Number(d.charge)) : null;
              const items = [
                { label: 'Power', value: onBattery ? 'On Battery' : 'On AC', sub: `NUT status ${st}`, tone: onBattery ? 'warn' : undefined },
              ];
              if (charge != null) {
                items.push({ label: 'Charge', value: `${charge}%`, sub: lowBattery ? 'NUT low battery point' : undefined, tone: lowBattery ? 'bad' : onBattery ? 'warn' : undefined });
              }
              if (d.runtime != null) {
                items.push({ label: 'Runtime', value: `${fmtMin(d.runtime)} min`, sub: 'at current load' });
              }
              if (d.load != null) {
                items.push({ label: 'Load', value: `${Math.round(Number(d.load))}%`, sub: 'of VA capacity' });
              }
              if (d.inputVoltage != null && d.outputVoltage != null) {
                items.push({ label: 'Voltage', value: `${Math.round(Number(d.inputVoltage))} → ${Math.round(Number(d.outputVoltage))} V`, sub: 'in → out' });
              }
              if (d.model) {
                items.push({ label: 'Model', value: String(d.model), sub: 'via NUT' });
              }
              const tone = lowBattery ? 'bad' : onBattery ? 'warn' : undefined;
              return {
                type: 'stats', title: 'UPS', icon: 'battery', items,
                summary: {
                  label: 'UPS', icon: 'battery',
                  value: onBattery ? (charge != null ? `${charge}%` : 'Battery') : (charge != null ? `${charge}%` : 'On AC'),
                  sub: lowBattery ? 'Low battery' : onBattery ? 'On battery' : 'On AC',
                  tone,
                  pct: 1,
                },
              };
            },
          },
        },
      };
    },
  });
