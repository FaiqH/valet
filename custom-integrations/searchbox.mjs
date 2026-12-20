export default ({ z, defineIntegration }) =>
  defineIntegration({
    type: 'searchbox',
    name: 'Media search boxes',
    config: z.object({
      kavita: z.string().optional(),
      lidarr: z.string().optional(),
      bindery: z.string().optional(),
      synthseek: z.string().optional(),
      comicarr: z.string().optional(),
    }),
    create(cfg) {
      const kavita = (cfg.kavita || 'http://192.168.1.164:5000').replace(/\/+$/, '');
      const lidarr = (cfg.lidarr || 'http://192.168.1.164:8686').replace(/\/+$/, '');
      const bindery = (cfg.bindery || 'http://192.168.1.164:8787').replace(/\/+$/, '');
      const synthseek = (cfg.synthseek || 'http://192.168.1.164:4400').replace(/\/+$/, '');
      const comicarr = (cfg.comicarr || 'http://192.168.1.164:8090').replace(/\/+$/, '');

      const widget = (title, icon, value, data) => ({
        title,
        interval: 3600,
        async fetch() {
          return {
            type: 'showcase',
            title,
            icon,
            visual: { kind: 'searchbox', data },
            items: [], // required by the showcase schema
            summary: { label: 'Search', icon, value },
          };
        },
      });

      return {
        widgets: {
          kavita: widget('Search books & comics', 'book', 'Kavita', {
            mode: 'kavita',
            base: kavita,
            placeholder: 'Book, ebook, or comic...',
            hint: 'Opens Kavita search across your series.',
          }),
          kavita_books: widget('Search books', 'book', 'Kavita', {
            mode: 'kavita',
            base: kavita,
            format: '3',
            placeholder: 'Book title...',
            hint: 'Opens Kavita filtered to Books.',
          }),
          kavita_comics: widget('Search comics', 'book-open', 'Kavita', {
            mode: 'kavita',
            base: kavita,
            format: '1',
            placeholder: 'Comic title...',
            hint: 'Opens Kavita filtered to Comics.',
          }),
          comics: widget('Find comics', 'book-open', 'Comicarr', {
            mode: 'comicarr',
            base: comicarr,
            placeholder: 'Comic title...',
            hint: 'Opens Comicarr - grabs go through Prowlarr to qBittorrent.',
          }),
          ebooks: widget('Find ebooks', 'book-open', 'Bindery', {
            mode: 'bindery',
            base: bindery,
            placeholder: 'Ebook title or author...',
            hint: 'Opens Bindery search - grab lands in qBittorrent, then Kavita.',
          }),
          audiobooks: widget('Find audiobooks', 'headphones', 'Bindery', {
            mode: 'bindery',
            base: bindery,
            placeholder: 'Audiobook title or author...',
            hint: 'Opens Bindery search - grab lands in qBittorrent, then Audiobookshelf.',
          }),
          music: widget('Search music', 'music', 'Lidarr', {
            mode: 'lidarr',
            base: lidarr,
            placeholder: 'Artist or album...',
            hint: 'Opens Lidarr search - add an artist to grab music.',
          }),
          synthseek: widget('Find music', 'search', 'SynthSeek', {
            mode: 'synthseek',
            base: synthseek,
            placeholder: 'Artist, album, or song...',
            hint: 'Opens SynthSeek - find music and request it (Soulseek via slskd).',
          }),
        },
      };
    },
  });
