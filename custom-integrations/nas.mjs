// Custom NAS sensors: SMART drive temps/power-on/size + RAM + CPU/temp + network.
// drives.json is written by scripts/drives_snapshot.sh (host cron as root,
// every 10 min) into /volume1/docker/valet/data/ = /app/data in this container.
// Glances cannot read SMART inside its unprivileged container, hence the host script.
import { readFileSync } from 'node:fs';

export default ({ z, fmt, defineIntegration }) => defineIntegration({
  type: 'nas',
  name: 'NAS sensors',
  config: z.object({
    file: z.string().default('/app/data/drives.json'),
    glances: z.string().url(),
    network: z.string().default('eth0'),
  }),
  create(cfg, ctx) {
    const widgets = {
      drives: {
        title: 'Drives', interval: 60_000, card: 'list',
        async fetch() {
          let data;
          try { data = JSON.parse(readFileSync(cfg.file, 'utf8')); } catch {
            return { type: 'list', title: 'Drives', icon: 'disk', items: [], empty: 'No SMART snapshot yet' };
          }
          const drives = data.drives ?? [];
          if (!drives.length) return { type: 'list', title: 'Drives', icon: 'disk', items: [], empty: 'No SMART snapshot yet' };
          // meter fill = real /volume1 usage (RAID1 mirror: both disks hold the same data).
          // glances fs fields: size/used/free/percent.
          let vol = null;
          try {
            const fs = await (await ctx.http(`${cfg.glances}/api/4/fs`, { as: 'response' })).json();
            vol = fs.find((f) => f.mnt_point === '/volume1') || null;
          } catch { /* meter falls back to empty if glances is down */ }
          const usedPct = vol ? Math.min(1, Math.max(0, (vol.used || 0) / (vol.size || 1))) : 0;
          const items = drives.map((d) => ({
            title: d.model || d.dev,
            subtitle: `Powered on ${fmt.span((d.powerOnHours || 0) * 36e5, { style: 'long', parts: 1 })} · ${fmt.bytes(d.bytes || 0, 0)}`,
            meta: `${d.temp}°C`,
            pct: usedPct,
            tone: (d.health && d.health !== 'PASSED') || d.temp >= 55 ? 'warn' : undefined,
          }));
          const hot = Math.max(...drives.map((d) => d.temp || 0));
          return {
            type: 'list', layout: 'temps', title: 'Drives', icon: 'disk', items,
            summary: {
              label: 'Drives', icon: 'disk',
              value: vol ? `${Math.round((vol.used || 0) / (vol.size || 1) * 100)}%` : '--',
              sub: vol ? `${fmt.bytes(vol.used, 0)} of ${fmt.bytes(vol.size, 0)} · ${hot}°C` : `${drives.length} disks · RAID1`,
              tone: hot >= 55 ? 'warn' : undefined,
              pct: usedPct,
            },
          };
        },
      },
      ram: {
        title: 'Memory', interval: 5_000, card: 'stats',
        async fetch() {
          const m = await (await ctx.http(`${cfg.glances}/api/4/mem`, { as: 'response' })).json();
          const pct = Math.round(m.percent);
          const tone = pct >= 90 ? 'warn' : undefined;
          return {
            type: 'stats', title: 'Memory', icon: 'memory',
            items: [{
              label: 'Used', value: `${pct}%`, unit: '',
              sub: `${fmt.bytes(m.used, 0)} of ${fmt.bytes(m.total, 0)}`,
              pct: pct / 100, tone,
            }],
            summary: { label: 'Memory', icon: 'memory', value: `${pct}%`, sub: `${fmt.bytes(m.used, 0)} of ${fmt.bytes(m.total, 0)}`, pct: pct / 100, tone },
          };
        },
      },
      // glances.tiles renders in the menubar but comes up EMPTY in-grid on 0.9.2,
      // so CPU/temp and network get their own stats cards here (owner request
      // 2026-12-07: cpu/gpu/temps/network like the demo #services page).
      cpu: {
        title: 'CPU', interval: 5_000, card: 'stats',
        async fetch() {
          let pct = null, temp = null;
          try {
            const c = await (await ctx.http(`${cfg.glances}/api/4/cpu`, { as: 'response' })).json();
            pct = c.total;
          } catch { /* card shows '--' if glances is down */ }
          try {
            const s = await (await ctx.http(`${cfg.glances}/api/4/sensors`, { as: 'response' })).json();
            const cores = s.filter((x) => x.type === 'temperature_core' && typeof x.value === 'number');
            const pkg = cores.find((x) => /composite|package/i.test(x.label));
            temp = pkg ? pkg.value : (cores.length ? Math.max(...cores.map((x) => x.value)) : null);
          } catch { /* temp line just drops */ }
          const tone = (pct >= 90 || temp >= 80) ? 'warn' : undefined;
          const items = [{
            label: 'Load', value: pct == null ? '--' : `${Math.round(pct)}%`,
            sub: '8 threads', pct: (pct ?? 0) / 100, tone,
          }];
          if (temp != null) items.push({ label: 'Temp', value: `${temp}°C`, sub: 'package', tone: temp >= 80 ? 'warn' : undefined });
          return {
            type: 'stats', title: 'CPU', icon: 'cpu', items,
            summary: { label: 'CPU', icon: 'cpu', value: pct == null ? '--' : `${Math.round(pct)}%`, sub: temp != null ? `${temp}°C` : undefined, pct: (pct ?? 0) / 100, tone },
          };
        },
      },
      // disk I/O rates (glances diskio, summed across all physical disks) -
      // shows read/write activity while the CPU/network cards stay quiet
      io: {
        title: 'Disk I/O', interval: 5_000, card: 'stats',
        async fetch() {
          let read = null, write = null;
          try {
            const d = await (await ctx.http(`${cfg.glances}/api/4/diskio`, { as: 'response' })).json();
            for (const disk of d) {
              read = (read || 0) + (disk.read_bytes_rate_per_sec || 0);
              write = (write || 0) + (disk.write_bytes_rate_per_sec || 0);
            }
          } catch { /* card shows '--' if glances is down */ }
          return {
            type: 'stats', title: 'Disk I/O', icon: 'disk',
            items: [
              { label: 'Read', value: read == null ? '--' : `${fmt.bytes(read, 0)}/s`, sub: 'all disks' },
              { label: 'Write', value: write == null ? '--' : `${fmt.bytes(write, 0)}/s`, sub: 'all disks' },
            ],
            summary: { label: 'I/O', icon: 'disk', value: read == null ? '--' : `${fmt.bytes(read, 0)}/s`, sub: write == null ? undefined : `write ${fmt.bytes(write, 0)}/s` },
          };
        },
      },
      net: {
        title: 'Network', interval: 5_000, card: 'stats',
        async fetch() {
          let down = null, up = null;
          try {
            const n = await (await ctx.http(`${cfg.glances}/api/4/network`, { as: 'response' })).json();
            const eth = n.find((i) => i.interface_name === cfg.network);
            if (eth) { down = eth.bytes_recv_rate_per_sec; up = eth.bytes_sent_rate_per_sec; }
          } catch { /* card shows '--' if glances is down */ }
          return {
            type: 'stats', title: 'Network', icon: 'network',
            items: [
              { label: 'Down', value: down == null ? '--' : `${fmt.bytes(down, 0)}/s`, sub: cfg.network },
              { label: 'Up', value: up == null ? '--' : `${fmt.bytes(up, 0)}/s`, sub: cfg.network },
            ],
            summary: { label: 'Network', icon: 'network', value: down == null ? '--' : `${fmt.bytes(down, 0)}/s`, sub: up == null ? undefined : `up ${fmt.bytes(up, 0)}/s` },
          };
        },
      },
    };
    return { widgets };
  },
});
