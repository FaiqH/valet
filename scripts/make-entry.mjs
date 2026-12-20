// dist/server.js is the esbuild bundle's entry point (Dockerfile CMD and npm
// start both run it). The build used to write it with a shell `echo`, which
// silently corrupted the file on Windows: cmd.exe keeps the double quotes, so
// the file contained a string literal ("import './server/main.js';") instead
// of the import, node exited 0 as an empty script, and every test that spawns
// the built server died at boot (test:hostile, test:exposure). Writing it from
// node is the same bytes on every platform.
import { mkdirSync, writeFileSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
writeFileSync('dist/server.js', "import './server/main.js';\n");
