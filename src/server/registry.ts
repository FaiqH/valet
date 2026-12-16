// What's the newest version of an image? Every registry speaks the same API, and Docker Hub, GHCR, lscr and Quay all hand
// out an anonymous token through the same challenge, so one path covers them. No digests: this reads tag names only, which
// is what a pinned compose file needs. A floating tag (latest) can't be compared this way, and says so.

export interface Ref { registry: string; repo: string; tag: string }
export function parseImage(image: string): Ref | null {
  if (!image || image.startsWith('sha256:')) return null;
  const at = image.split('@')[0], colon = at.lastIndexOf(':'), hasTag = colon > at.lastIndexOf('/');
  const name = hasTag ? at.slice(0, colon) : at, tag = hasTag ? at.slice(colon + 1) : 'latest';
  const parts = name.split('/'), first = parts[0];
  if (/[.:]/.test(first) || first === 'localhost') return { registry: first === 'docker.io' ? 'registry-1.docker.io' : first, repo: parts.slice(1).join('/'), tag };
  return { registry: 'registry-1.docker.io', repo: parts.length === 1 ? `library/${name}` : name, tag };
}

interface Version { prefix: string; nums: number[]; suffix: string }
/** "v1.2.3-alpine" → parts. A commit hash on the end ("2026.10.25-54ca1d9cf") isn't part of the version's identity. */
export function parseVersion(tag: string): Version | null {
  const m = tag.match(/^([a-zA-Z]*?)(\d+(?:\.\d+)*)(.*)$/);
  if (!m) return null;
  return { prefix: m[1], nums: m[2].split('.').map(Number), suffix: m[3].replace(/-[0-9a-f]{7,40}$/, '') };
}
const UNSTABLE = /(^|[-._])(rc|beta|alpha|dev|nightly|edge|canary|pre|test|snapshot)/i;
const newer = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };

/** The newest tag of the same shape: same prefix, same parts, same flavour (-alpine stays -alpine), stable only. */
export function newest(current: string, tags: string[]) {
  const me = parseVersion(current);
  if (!me) return null;
  let best: { tag: string; nums: number[] } | null = null;
  for (const t of tags) {
    if (t === current || UNSTABLE.test(t)) continue;
    const v = parseVersion(t);
    if (!v || v.prefix !== me.prefix || v.suffix !== me.suffix || v.nums.length !== me.nums.length) continue;
    if (newer(v.nums, best?.nums ?? me.nums)) best = { tag: t, nums: v.nums };
  }
  return best && { tag: best.tag, major: best.nums[0] !== me.nums[0] };
}

type Get = (url: string, headers?: Record<string, string>) => Promise<Response>;
/** Every tag of an image worth comparing, or null if the registry won't say. A registry answers in pages (ghcr.io: 1000 at
 *  most) and names the next in a Link header. Immich has tens of thousands of build tags (commit-…, pr-…), more than
 *  PAGES of them, so when the list runs past that it's read once more from the running tag on (`last`): ghcr.io lists
 *  tags oldest first, so that's everything published since, which is where a newer version is. */
const PAGES = 20;
export async function listTags(ref: Ref, get: Get) {
  const base = `https://${ref.registry}`, list = `${base}/v2/${ref.repo}/tags/list?n=1000`;
  let auth: Record<string, string> | undefined, r = await get(list);
  if (r.status === 401) {
    const c = r.headers.get('www-authenticate') ?? '', part = (k: string) => c.match(new RegExp(`${k}="([^"]+)"`))?.[1];
    const realm = part('realm');
    if (!realm) return null;
    const q = new URLSearchParams({ service: part('service') ?? '', scope: part('scope') ?? `repository:${ref.repo}:pull` });
    const t = await get(`${realm}?${q}`);
    if (!t.ok) return null;
    const j = await t.json() as { token?: string; access_token?: string };
    auth = { Authorization: `Bearer ${j.token ?? j.access_token}` };
    r = await get(list, auth);
  }
  if (!r.ok) return null;
  /** Reads pages on from a first answer; true if there were more than PAGES of them. */
  const read = async (first: Response, into: Set<string>) => {
    for (let page = 0, res = first; ; page++) {
      if (!res.ok) return false;
      for (const t of (await res.json() as { tags?: string[] | null }).tags ?? []) into.add(t);
      const next = res.headers.get('link')?.match(/<([^>]+)>\s*;\s*rel="?next"?/)?.[1], to = next && new URL(next, base);
      if (!to || to.origin !== base) return false;   // the next page stays on the registry the token is for
      if (page + 1 >= PAGES) return true;
      res = await get(to.href, auth);
    }
  };
  const tags = new Set<string>();
  if (await read(r, tags)) { const since = await get(`${list}&last=${encodeURIComponent(ref.tag)}`, auth); if (since.ok) await read(since, tags); }
  return [...tags];
}

/** The lines of release notes someone updating needs to see. */
export const warnings = (notes: string) => notes.split('\n').map(l => l.replace(/\*\*|`/g, '').replace(/^[\s#*>-]+/, '').trim())
  .filter(l => /breaking|migrat|action required|manual step|must (update|change|run)|deprecat|removed support|no longer supported/i.test(l) && l.length < 240).slice(0, 5);
