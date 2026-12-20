// Mullvad VPN status card for the System tab (owner ask 2026-12-09: "add it
// as an integration and place it up with the rest of the stats, such as cpu,
// memory, storage - right after storage").
//
// Data: the vpn-panel container's status.sh (lighttpd :8890, cgi-bin) returns
// {"gluetun":"<container state>","tunnel":<gluetun /v1/vpn/status JSON|null>,
//  "exit_ip":"...","endpoint":"...","city":"..."}. 60s poll: each fetch makes
// the panel exec into gluetun and hit api.ipify, so this is NOT a 5s card.
// Control (toggle/server switch/exit-IP test) stays in the vpn-panel UI; the
// Apps grid "Mullvad VPN" tile already links it.
export default ({ z, defineIntegration }) =>
  defineIntegration({
    type: 'mullvad',
    name: 'Mullvad VPN',
    config: z.object({
      url: z.string().url(),
    }),
    create(cfg, ctx) {
      const UP = /running|healthy/i;
      return {
        widgets: {
          vpn: {
            title: 'VPN', interval: 60_000, card: 'stats',
            async fetch() {
              let d = null;
              try {
                // ctx.http is valet's plugin fetch channel - NODE GLOBAL fetch
                // SILENTLY FAILS inside the plugin runtime (VAL-031: exec
                // probes succeed while the server's own fetch always throws).
                d = await (await ctx.http(cfg.url + '/cgi-bin/status.sh', { as: 'response' })).json();
              } catch { /* card shows the down state below */ }
              const tun = d && d.tunnel && d.tunnel.status ? String(d.tunnel.status).toLowerCase() : null;
              const on = tun ? UP.test(tun) : false;
              // owner rule 2026-12-10: menubar rings render FULL solid color by
              // state, not a dot on an empty track (pct:1 fills the 75%-arc;
              // tone drives the color - down = red, up = green default).
              const tone = !on ? 'bad' : undefined;
              const items = [
                { label: 'Tunnel', value: on ? 'On' : 'Off', sub: tun || (d && d.gluetun) || 'panel unreachable', tone },
              ];
              if (d && d.city) items.push({ label: 'Server', value: d.city, sub: d.endpoint || undefined });
              if (d && d.exit_ip) items.push({ label: 'Exit IP', value: d.exit_ip, sub: 'public' });
              return {
                type: 'stats', title: 'VPN', icon: 'shield', items,
                summary: {
                  label: 'VPN', icon: 'shield',
                  value: on ? 'On' : 'Off',
                  sub: d && d.city ? d.city : (d && d.gluetun) || 'vpn-panel unreachable',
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

// (removed: plain global fetch + AbortController timeout - ctx.http is the
// plugin fetch channel; valet manages its timeouts, VAL-031)
