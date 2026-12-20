// Releases: one "releases calendar" each for music (Lidarr) and comics (Comicarr).
// Lidarr: /api/v1/calendar with the X-Api-Key header (same key the builtin
// lidarr stats service uses). Comicarr: /api/dashboard/upcoming behind the
// comicarr_session cookie and the X-Requested-With CSRF header, same login
// dance as comicarr.mjs. Both render as the builtin `calendar` card, so each
// gets an agenda plus a browsable month with no custom web code.
export default ({ fmt, z, defineIntegration }) => defineIntegration({
  // type 'releases' collides with a built-in bundling of repos, so 'newreleases'
  type: 'newreleases',
  name: 'Releases',
  config: z.object({
    lidarrUrl: z.string().url().optional(),
    lidarrKey: z.string().optional(),
    comicarrUrl: z.string().url().optional(),
    comicarrUsername: z.string().optional(),
    comicarrPassword: z.string().optional(),
    days: z.number().int().min(7).max(90).optional(),   // how far ahead to look (default 45)
    back: z.number().int().min(0).max(30).optional(),   // past days kept visible (default 3)
  }),
  create(cfg, ctx) {
    const days = cfg.days ?? 45, back = cfg.back ?? 3;
    const ymd = (t) => {
      const d = new Date(t);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    const from = ymd(Date.now() - back * 864e5);
    const to = ymd(Date.now() + days * 864e5);

    // Lidarr calendar: album releases. A plain YYYY-MM-DD or a midnight UTC
    // stamp reads as an all-day event; anything with a real time shows timed.
    const MUSIC = 'Lidarr';
    async function lidarrEvents() {
      if (!cfg.lidarrUrl || !cfg.lidarrKey) return [];
      const base = cfg.lidarrUrl.replace(/\/$/, '');
      const res = await ctx.http(
        `${base}/api/v1/calendar?start=${encodeURIComponent(from)}&end=${encodeURIComponent(to)}`,
        { as: 'response', headers: { 'X-Api-Key': cfg.lidarrKey }, insecure: true },
      );
      if (!res.ok) { await res.body?.cancel(); throw new Error(`Lidarr answered ${res.status}`); }
      const items = JSON.parse(await res.text());
      const out = [];
      for (const it of items) {
        const when = it.releaseDate;
        if (!when || !it.title) continue;
        const allDay = /^\d{4}-\d{2}-\d{2}$/.test(when) || /T00:00(:00(\.\d+)?)?Z?$/.test(when);
        out.push({
          title: it.title,
          calendar: MUSIC,
          ...(allDay ? { start: when.slice(0, 10), allDay: true } : { start: when }),
          ...(it.artist?.artistName ? { location: it.artist.artistName } : {}),
        });
      }
      return out;
    }

    // Comicarr upcoming releases. The live stack answers {"releases":[...]};
    // field names are picked defensively until items exist to pin them down.
    const COMICS = 'Comicarr';
    const comicCookie = cfg.comicarrUrl ? ctx.session(async () => {
      const base = cfg.comicarrUrl.replace(/\/$/, '');
      const res = await ctx.http(`${base}/api/auth/login`, {
        as: 'response', method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'ComicarrFrontend' },
        body: JSON.stringify({ username: cfg.comicarrUsername, password: cfg.comicarrPassword }),
      });
      const sid = res.headers.get('set-cookie')?.match(/comicarr_session=[^;]+/)?.[0];
      if (!sid) throw new Error('Comicarr login failed');
      return sid;
    }) : null;
    const pick = (o, keys) => keys.map((k) => o?.[k]).find((v) => v != null && v !== '');

    async function comicEvents() {
      if (!comicCookie) return [];
      const base = cfg.comicarrUrl.replace(/\/$/, '');
      const res = await ctx.http(`${base}/api/dashboard/upcoming`, {
        as: 'response', headers: { Cookie: await comicCookie.get(), 'X-Requested-With': 'ComicarrFrontend' }, insecure: true,
      });
      if (res.status === 401) { comicCookie.reset(); throw new Error('Comicarr relogin'); }
      if (!res.ok) { await res.body?.cancel(); throw new Error(`Comicarr answered ${res.status}`); }
      const body = JSON.parse(await res.text());
      const items = Array.isArray(body) ? body : (body.releases ?? body.items ?? body.comics ?? body.upcoming ?? []);
      const out = [];
      for (const it of items) {
        if (!it || typeof it !== 'object') continue;
        const title = pick(it, ['title', 'name', 'comicName', 'seriesTitle', 'series']);
        const when = pick(it, ['releaseDate', 'release_date', 'date', 'when', 'onSaleDate', 'street_date']);
        if (!title || !when) continue;
        const allDay = /^\d{4}-\d{2}-\d{2}$/.test(when) || /T00:00(:00(\.\d+)?)?Z?$/.test(when);
        out.push({
          title: title + (it.issueNumber != null ? ` #${it.issueNumber}` : ''),
          calendar: COMICS,
          ...(allDay ? { start: when.slice(0, 10), allDay: true } : { start: when }),
        });
      }
      return out;
    }

    const widgetBase = (title, empty) => ({
      title, interval: 30 * 60_000, card: 'calendar',
    });
    const card = (events, title, empty) => ({
      type: 'calendar', title, icon: 'calendar', events,
      from, to, empty,
      summary: {
        label: title, icon: 'calendar',
        value: events.length ? String(events.length) : 'None',
        sub: `next ${days} days`,
      },
    });

    return {
      widgets: {
        music: {
          ...widgetBase('Music releases'),
          async fetch() {
            let events;
            try { events = await lidarrEvents(); }
            catch (e) { return card([{ title: `Releases calendar unavailable: ${e.message}`, start: from, calendar: '' }], 'Music releases', 'Sign-in problem'); }
            return card(events, 'Music releases', 'No monitored releases coming up');
          },
        },
        comics: {
          ...widgetBase('Comic releases'),
          async fetch() {
            let events;
            try { events = await comicEvents(); }
            catch (e) { return comicCookie ? (comicCookie.reset(), card([{ title: `Releases calendar unavailable: ${e.message}`, start: from, calendar: '' }], 'Comic releases', 'Sign-in problem')) : card([], 'Comic releases', 'No releases coming up'); }
            return card(events, 'Comic releases', 'No monitored releases coming up');
          },
        },
      },
      tools: {
        releases_upcoming: {
          find: 'query',
          label: 'Checked upcoming releases',
          description: 'Upcoming album and comic releases: what arrives within the next two months.',
          access: 'read', input: z.object({}),
          async run() {
            const [music, comics] = await Promise.all([lidarrEvents().catch(() => []), comicEvents().catch(() => [])]);
            const all = [...music, ...comics].sort((a, b) => String(a.start).localeCompare(String(b.start)));
            return {
              data: all,
              card: all.length ? { type: 'list', title: 'Upcoming releases', icon: 'calendar', items: all.slice(0, 12).map((e) => ({ title: e.title, subtitle: e.calendar, meta: e.start })) } : { type: 'text', text: 'Nothing has a release date on the calendar right now.' },
            };
          },
        },
      },
    };
  },
});
