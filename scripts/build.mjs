import { build } from 'esbuild'
import { readFile, chmod } from 'node:fs/promises'
const pkg = JSON.parse(await readFile('package.json','utf8'))
await build({
  entryPoints: { codex: 'apps/aen/src/codex.ts', aen: 'apps/aen/src/main.ts', mcp: 'apps/mcp/src/main.ts', hub: 'apps/hub/src/main.ts', client: 'packages/client/src/index.ts' },
  platform: 'node', target: 'node22', format: 'esm', bundle: true, outdir: 'dist',
  external: Object.keys(pkg.dependencies), legalComments: 'eof',
})
for (const file of Object.values(pkg.bin)) await chmod(file, 0o755)
