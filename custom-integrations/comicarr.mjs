// Comicarr (frankieramirez/comicarr): the comics auto-grab pipeline.
// Comicarr has no API key for the dashboard routes: it reads a JWT from the
// HttpOnly `comicarr_session` cookie, so this logs in and replays the cookie,
// the same way Valet's own qBittorrent integration does.
// 2026-12-08: every Comicarr API call requires the common frontend header
// `X-Requested-With: ComicarrFrontend` (frontend/src/lib/api.ts COMMON_HEADERS;
// the CSRF middleware 403s {"detail":"CSRF validation failed"} without it - no
// token handshake, Origin/Referer do not help). This integration never sent
// it, which is why the dashboard showed "Sign in to Comicarr" permanently.
//
//   integrations:
//     comicarr:
//       type: comicarr
//       url: http://192.168.1.164:8090
//       username: ${VALET_COMICARR_USER}
//       password: ${VALET_COMICARR_PASS}
export default ({ z, fmt, defineIntegration }) => defineIntegration({
  type: 'comicarr',
  name: 'Comicarr',
  config: z.object({
    url: z.string().url(),
    username: z.string(),
    password: z.string(),
    href: z.string().optional(),
  }),
  create(cfg, ctx) {
    const base = cfg.url.replace(/\/$/, '');
    // the CSRF middleware demands this on every /api call, login included
    const COMMON = { 'Content-Type': 'application/json', 'X-Requested-With': 'ComicarrFrontend' };
    const cookie = ctx.session(async () => {
      const res = await ctx.http(`${base}/api/auth/login`, {
        as: 'response', method: 'POST',
        headers: { ...COMMON },
        body: JSON.stringify({ username: cfg.username, password: cfg.password }),
      });
      const sid = res.headers.get('set-cookie')?.match(/comicarr_session=[^;]+/)?.[0];
      if (!sid) throw new Error('Comicarr login failed');
      return sid;
    });
    async function api(path) {
      const go = async () => ctx.http(`${base}/api/${path}`, { as: 'response', headers: { Cookie: await cookie.get(), 'X-Requested-With': 'ComicarrFrontend' } });
      let res = await go();
      if (res.status === 401) { cookie.reset(); res = await go(); }
      if (!res.ok) throw new Error(`Comicarr answered ${res.status}`);
      return res.json();
    }

    const setup = {
      type: 'stats', title: 'Comics Pipeline', icon: 'book',
      summary: { label: 'Comics Pipeline', icon: 'book', value: '—', sub: 'Sign in to Comicarr to finish setup' },
      items: [],
    };

    const widgets = {
        library: {
          title: 'Comics Pipeline', interval: 300_000, card: 'stats',
          async fetch() {
            let stats;
            try { stats = (await api('dashboard/library')).stats; } catch { return setup; }
            return {
              type: 'stats', title: 'Comics Pipeline', icon: 'book', href: cfg.href ?? cfg.url,
              summary: { label: 'Comics', icon: 'book', value: String(stats.total_issues ?? 0), sub: `${stats.total_series ?? 0} series`,
                detail: stats.total_expected ? `${stats.total_expected} on watch` : undefined,
                tone: stats.completion_pct >= 90 ? 'good' : 'neutral' },
              items: [
                { label: 'Series', value: stats.total_series ?? 0 },
                { label: 'Issues', value: stats.total_issues ?? 0 },
                { label: 'Expected', value: stats.total_expected ?? 0 },
                { label: 'Complete', value: Math.round(stats.completion_pct ?? 0), unit: '%' },
              ],
            };
          },
        },
        activity: {
          title: 'Comic Activity', interval: 60_000, card: 'list',
          async fetch() {
            let events;
            try { events = (await api('dashboard/activity?days=14')).events ?? []; }
            catch { return { type: 'list', title: 'Comic Activity', icon: 'book', items: [], empty: 'Sign in to Comicarr to see activity' }; }
            return {
              type: 'list', title: 'Comic Activity', icon: 'book', href: cfg.href ?? cfg.url,
              empty: 'No comic activity yet',
              items: events.slice(0, 8).map(e => ({
                title: e.subject_label ?? e.activity,
                subtitle: [e.activity, e.status].filter(Boolean).join(' · '),
                meta: e.created_at ? fmt.ago(e.created_at) : undefined,
                tone: /fail|error/i.test(String(e.status)) ? 'bad' : undefined,
              })),
            };
          },
        },
    };

    return {
      widgets,
      tools: {
        comics_status: {
          label: 'Checked the comics pipeline',
          description: 'Comicarr comic library counts: series, issues, expected issues, completion percent.',
          access: 'read', input: z.object({}),
          async run() {
            const { stats } = await api('dashboard/library');
            return { data: stats, card: await widgets.library.fetch() };
          },
        },
      },
    };
  },
});
