// request.mjs - Jellyseerr search-box card (dashboard Media tab).
// The card itself takes the text input; submitting opens Jellyseerr's search
// results page in a new tab, where the request is confirmed. Valet showcase
// contract: /app/docs/integrations.md.
export default ({ z, defineIntegration }) =>
  defineIntegration({
    type: 'request',
    name: 'Request box',
    config: z.object({
      url: z.string().optional(),
    }),
    create(cfg) {
      const base = cfg.url || 'http://192.168.1.164:5055';
      return {
        widgets: {
          box: {
            title: 'Request something',
            interval: 3600,
            async fetch() {
              return {
                type: 'showcase',
                title: 'Request something',
                icon: 'search',
                visual: { kind: 'request', data: { url: base } },
                items: [], // required by the showcase schema
                summary: { label: 'Jellyseerr', icon: 'search', value: 'type + Enter' },
              };
            },
          },
        },
      };
    },
  });
