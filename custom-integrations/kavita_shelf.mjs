// Kavita library shelf: a covers shelf of every series, newest first.
// Built for Kavita 1.x ("new Kavita" install on :5000), whose API differs from
// the Kavita 0.x the bundled integration was written against. Login answer
// shape, tile/image plumbing and the Series/all-v2 contract follow the bundled
// kavita integration in /app/dist/server/main.js; Kavita 1.x answers 404 for
// GET on the Series/* v2 routes but 401 for the right POST verb (verb-mismatch
// quirk of this ASP.NET install), so `Series/all-v2` is POSTed.
//
// ONE LOGIN FOR ALL INSTANCES: the module-level session cache below is shared
// by every kavita_shelf instance (Books shelf + Comics shelf), so the pair
// performs a single Kavita sign-in. Concurrent per-instance logins for one
// user race inside Kavita 1.x (EF Core DbUpdateConcurrencyException when it
// stamps LastActive -> HTTP 500); single-flighting removes the race instead of
// papering over it with retries.
//
//   integrations:
//     kavita_shelf:
//       type: kavita_shelf
//       url: http://192.168.1.164:5000
//       username: ${VALET_KAVITA_USER}
//       password: ${VALET_KAVITA_PASS}
//       libraries: [Books]   # optional: keep only these library names
//
// `libraries` filters by library NAME (case-insensitive). The Series/all-v2
// DTO carries libraryId/libraryName but no libraryType, so names are the only
// stable key across instances. Two instances (one per library) let one page
// show separate shelves.
// Shared across every instance of this plugin type (Valet loads the module
// once and calls create() per configured instance).
const SESSION_TTL = 6 * 60 * 60_000; // re-login well before Kavita's JWT expiry
const sessions = new Map(); // `${url}|${account}` -> {token,key,exp} | {promise}

export default ({ z, defineIntegration }) => defineIntegration({
  type: 'kavita_shelf',
  name: 'Kavita library',
  config: z.object({
    url: z.string().url(),
    href: z.string().optional(),
    username: z.string().optional(),
    password: z.string().optional(),
    key: z.string().optional(),    // an API key instead of a password: account -> API keys
    insecure: z.boolean().optional(),
    libraries: z.array(z.string()).optional(),  // library names to keep; omit = all
  }).refine((c) => c.key || (c.username && c.password), 'give a key, or a username and password'),
  create(cfg, ctx) {
    const base = cfg.url.replace(/\/$/, '');
    const web = (cfg.href ?? base).replace(/\/$/, '');
    const libs = cfg.libraries?.length ? new Set(cfg.libraries.map((s) => s.toLowerCase())) : undefined;
    const inLibs = (s) => !libs || libs.has(String(s.libraryName ?? '').toLowerCase());
    const shelfTitle = libs ? cfg.libraries.join(' & ') : 'Your series';
    const cacheKey = `${base}|${cfg.key ?? cfg.username}`;
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    async function doLogin() {
      const body = JSON.stringify(cfg.key ? { username: '', password: '', apiKey: cfg.key } : { username: cfg.username, password: cfg.password, apiKey: '' });
      let lastErr;
      // Jittered retry is a safety net for transient 500s; single-flighting
      // below is what actually removes the concurrent-login race. 4xx (bad
      // credentials) never retries.
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          const r = await ctx.http(`${base}/api/Account/login`, {
            method: 'POST', insecure: cfg.insecure,
            headers: { 'Content-Type': 'application/json' }, body,
          });
          if (!r?.token) throw new Error('Kavita refused the sign-in');
          return { token: String(r.token), key: cfg.key ?? (typeof r.apiKey === 'string' && r.apiKey ? r.apiKey : r.authKeys?.[0]?.key) };
        } catch (e) {
          lastErr = e;
          if (/answered 4\d\d/.test(String(e?.message))) throw e;
          await sleep(300 + attempt * 700 + Math.random() * 500);
        }
      }
      throw lastErr;
    }
    const session = {
      get() {
        const cur = sessions.get(cacheKey);
        if (cur) {
          if (cur.promise) return cur.promise;      // another instance is mid-login: share it
          if (cur.exp > Date.now()) return Promise.resolve(cur);
        }
        const pending = {};
        pending.promise = doLogin()
          .then((s) => {
            const filled = { ...s, exp: Date.now() + SESSION_TTL };
            sessions.set(cacheKey, filled);
            return filled;
          })
          .catch((e) => {
            if (sessions.get(cacheKey) === pending) sessions.delete(cacheKey);
            throw e;
          });
        sessions.set(cacheKey, pending);
        return pending.promise;
      },
      reset() { sessions.delete(cacheKey); },
    };
    async function api(path, init = {}, retry = true) {
      const s = await session.get();
      const res = await ctx.http(`${base}/api/${path}`, { ...init, as: 'response', insecure: cfg.insecure, timeout: 15_000, headers: { Authorization: `Bearer ${s.token}`, Accept: 'application/json', 'Content-Type': 'application/json' } });
      if (res.status === 401 && retry) { await res.body?.cancel(); session.reset(); return api(path, init, false); }
      if (!res.ok) throw new Error(`Kavita answered ${res.status}`);
      const text = await res.text();
      return text ? JSON.parse(text) : undefined;
    }
    const int = (v) => typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : undefined;
    const progress = (s) => s.pages ? Math.min(1, (s.pagesRead ?? 0) / s.pages) : undefined;
    const name2 = (s) => s.localizedName || s.name;
    const href = (s) => int(s.libraryId) && int(s.id ?? s.seriesId) ? `${web}/library/${s.libraryId}/series/${s.id ?? s.seriesId}` : web;
    const tile = (s) => {
      const pct = progress(s), id = int(s.id ?? s.seriesId);
      return {
        id: String(id ?? name2(s)),
        title: name2(s),
        subtitle: s.libraryName,
        image: id ? ctx.image(String(id)) : undefined,
        href: href(s),
        badge: pct && pct < 1 ? `${Math.round(pct * 100)}%` : undefined,
      };
    };
    const COVER = { type: 'shelf', title: shelfTitle, icon: 'book', href: web, source: { name: 'Kavita', icon: '/api/icon/kavita' }, aspect: 'poster', layout: 'row' };
    return {
      widgets: {
        covers: {
          title: 'Series covers',
          interval: 5 * 60_000, card: 'shelf',
          async fetch() {
            let list;
            try { list = await api('Series/all-v2?pageNumber=1&pageSize=24', { method: 'POST', body: JSON.stringify({}) }) ?? []; }
            catch (e) { return { ...COVER, title: shelfTitle, empty: `Kavita library unavailable: ${e.message}`, items: [], summary: { label: 'Kavita', icon: 'book', value: '—', sub: 'sign-in needed' } }; }
            const sorted = list.slice().sort((a, b) => String(b.created ?? b.createdUtc ?? '').localeCompare(String(a.created ?? a.createdUtc ?? ''))).filter((s) => int(s.id) && inLibs(s)).slice(0, 24);
            return {
              ...COVER,
              items: sorted.map(tile),
              empty: 'No series yet',
              note: sorted.length ? `${sorted.length} series` : undefined,
              summary: { label: 'Series', icon: 'book', value: sorted.length ? name2(sorted[0]) : 'None', sub: sorted.length ? 'Latest' : undefined, image: sorted.length && int(sorted[0].id) ? ctx.image(String(sorted[0].id)) : undefined },
            };
          },
        },
      },
      tools: {
        library_shelf: {
          find: 'query',
          label: 'Looked at the Kavita shelf',
          description: "The person's Kavita series shelf: series by title with their library name (limited to the configured libraries, if any).",
          access: 'read', input: z.object({}),
          async run() {
            const list = (await api('Series/all-v2?pageNumber=1&pageSize=24', { method: 'POST', body: JSON.stringify({}) }) ?? []).filter((s) => int(s.id) && inLibs(s));
            return {
              data: list.map((s) => ({ id: s.id, title: name2(s), library: s.libraryName })),
              card: list.length ? { ...COVER, title: shelfTitle, items: list.map(tile) } : { type: 'text', text: 'The Kavita shelf is empty or unreachable.' },
            };
          },
        },
      },
      async image(ref) {
        if (!/^\d{1,10}$/.test(ref)) throw new Error('bad image ref');
        const s = await session.get();
        const q = new URLSearchParams({ seriesId: ref, ...(s.key ? { apiKey: s.key } : {}) });
        return ctx.http(`${base}/api/Image/series-cover?${q}`, { as: 'response', insecure: cfg.insecure, headers: { Authorization: `Bearer ${s.token}` }, timeout: 10_000 });
      },
    };
  },
});
