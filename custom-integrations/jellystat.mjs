// Jellystat play statistics (Jellystat-API-Core on :17995, .NET/Swashbuckle).
// API contract verified against the live /openapi/v1.json on 12-12:
//   - auth = header `x-api-token` (Settings > API Keys; we mint one named
//     "valet" server-side from the admin credentials in .env)
//   - GET /Stats/LibraryStats | /Stats/UserStats | /Stats/MostPopularItems
//     (params Page/PageSize/OrderBy/Filter/ServerId/days) return
//     { count, data: [...] } paging envelopes
//   - GET /Proxy/Images/Items/Primary (ServerId, Id, Width, Quality, Blur)
//     needs NO auth, so shelf tiles can <img> straight from it
//   - playDuration may arrive as Jellyfin ticks (1e7 = 1s); treated there.
// Shelf/stats card shapes follow the custom plugins (kavita_shelf.mjs,
// audiobookshelf.status in the bundle). No sign-in session: the key is static.
//
//   integrations:
//     jellystat:
//       type: jellystat
//       url: http://192.168.1.164:17995
//       apiKey: ${VALET_JELLYSTAT_KEY}
export default ({ z, defineIntegration }) => defineIntegration({
  type: 'jellystat',
  name: 'Jellystat',
  config: z.object({
    url: z.string().url(),
    href: z.string().optional(),
    apiKey: z.string().min(1),
    // 1-90 like the bundle's stats windows; Jellystat accepts any small int
    days: z.coerce.number().int().min(1).max(90).optional().default(30),
    insecure: z.boolean().optional(),
  }),
  create(cfg, ctx) {
    const base = cfg.url.replace(/\/$/, '');
    const web = (cfg.href ?? base).replace(/\/$/, '');
    async function api(path) {
      const res = await ctx.http(`${base}${path}`, {
        as: 'response', insecure: cfg.insecure, timeout: 15_000,
        headers: { 'x-api-token': cfg.apiKey, Accept: 'application/json' },
      });
      if (!res.ok) throw new Error(`Jellystat answered ${res.status}`);
      const text = await res.text();
      return text ? JSON.parse(text) : undefined;
    }
    const paging = async (route, query) => (await api(`${route}?${query}`))?.data ?? [];
    const n = (v) => { const x = typeof v === 'string' ? Number(v) : v; return Number.isFinite(x) ? x : 0; };
    // Jellyfin ticks (1e7/s) vs seconds vs ms: pick the sane scale.
    const secs = (v) => {
      const x = Math.abs(n(v));
      if (x > 1e12) return x / 1e7;   // ticks
      if (x > 1e9) return x / 1e3;    // ms
      return x;                        // seconds
    };
    const dur = (v) => {
      const s = Math.round(secs(v));
      if (!s) return undefined;
      const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
      return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
    };
    const plays = (v) => { const p = n(v); return p ? `${Math.round(p)} plays` : undefined; };
    const TILE = (s) => ({
      id: String(s.id ?? s.name ?? Math.random()),
      title: s.name ?? 'Unknown',
      subtitle: [plays(s.playCount), dur(s.playDuration)].filter(Boolean).join(' · '),
      image: /\b[0-9a-f]{8,}|^[0-9A-Za-z_-]{8,64}$/.test(String(s.id ?? '')) ? ctx.image(String(s.serverId ?? 'x') + ',' + String(s.id)) : undefined,
      href: web,
    });
    return {
      widgets: {
        stats: {
          title: 'Jellystat',
          interval: 10 * 60_000, card: 'stats',
          async fetch() {
            const q = `Page=1&PageSize=50&days=${cfg.days}`;
            let libs = [], users = [];
            try {
              [libs, users] = await Promise.all([
                paging('/Stats/LibraryStats', q),
                paging('/Stats/UserStats', q),
              ]);
            } catch (e) {
              return { type: 'stats', title: 'Jellystat', icon: 'play', href: web, source: { name: 'Jellystat', icon: 'play' },
                summary: { label: 'Jellystat', icon: 'play', value: '—', sub: e.message }, items: [] };
            }
            const totalPlays = libs.reduce((a, l) => a + n(l.playCount), 0);
            const totalDur = libs.reduce((a, l) => a + secs(l.playDuration ?? l.playbackDuration), 0);
            const items = [
              ...libs.sort((a, b) => n(b.playCount) - n(a.playCount)).slice(0, 6)
                .map((l) => ({ label: l.name, value: `${Math.round(n(l.playCount))}`, sub: [dur(l.playDuration ?? l.playbackDuration), l.type].filter(Boolean).join(' · ') })),
              ...users.sort((a, b) => n(b.playCount) - n(a.playCount)).slice(0, 2)
                .map((u) => ({ label: u.username ?? 'User', value: `${Math.round(n(u.playCount))}`, sub: dur(u.playDuration), tone: 'info' })),
            ];
            return {
              type: 'stats',
              title: `Plays, last ${cfg.days}d`, icon: 'play', href: web,
              source: { name: 'Jellystat', icon: 'play' },
              summary: { label: 'Total plays', icon: 'play', value: `${Math.round(totalPlays)}`, sub: dur(totalDur) ? `${dur(totalDur)} watched` : 'across all libraries' },
              items,
              note: `${libs.length} libraries, ${users.length} users`,
            };
          },
        },
        popular: {
          title: 'Most popular',
          interval: 30 * 60_000, card: 'shelf',
          async fetch() {
            const COVER = { type: 'shelf', title: `Most popular, last ${cfg.days}d`, icon: 'flame', href: web, source: { name: 'Jellystat', icon: 'play' }, aspect: 'poster', layout: 'row' };
            let list = [];
            try {
              const all = await paging('/Stats/MostPopularItems', `Page=1&PageSize=60&days=${cfg.days}`);
              // MostPopularItems spans every library (Music included) and the
              // endpoint has no library filter; the widget lives on TV & Film,
              // so keep video item types only (owner 12-13: Daft Punk on the
              // movies page). Over-fetch 60, filter, keep top 16.
              const VIDEO = new Set(['Movie', 'Series', 'Episode', 'Season', 'Trailer']);
              list = all.filter((x) => VIDEO.has(x.type)).slice(0, 16);
            }
            catch (e) { return { ...COVER, items: [], empty: `Jellystat unavailable: ${e.message}` }; }
            return {
              ...COVER,
              items: list.map(TILE),
              empty: 'No plays recorded yet',
              note: list.length ? `${list.length} titles` : undefined,
            };
          },
        },
      },
      async image(ref) {
        // ref = "<serverId>,<itemId>" — both ids are opaque strings; the image
        // proxy needs no key (openapi: security none)
        const m = /^([0-9A-Za-z_-]{1,64}),([0-9A-Za-z_-]{1,64})$/.exec(ref);
        if (!m) throw new Error('bad image ref');
        const q = new URLSearchParams({ ServerId: m[1], Id: m[2], Width: '400', Quality: '90' });
        return ctx.http(`${base}/Proxy/Images/Items/Primary?${q}`, { as: 'response', insecure: cfg.insecure, timeout: 10_000 });
      },
    };
  },
});
