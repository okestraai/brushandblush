#!/usr/bin/env node
/**
 * Runs a package's CLI through `node` directly: `node scripts/bin.cjs <bin> [...args]`.
 *
 * Why: the repo lives in "Brush & Blush". On Windows, npm runs scripts through cmd.exe and the
 * node_modules/.bin/*.cmd shims break on the `&` in the path ("Cannot find module C:\...\typescript\bin\tsc").
 * Resolving the bin ourselves and spawning node avoids the shim entirely and behaves the same on Linux/Docker.
 */
const { spawnSync } = require('node:child_process');
const { dirname, join } = require('node:path');
const { readFileSync } = require('node:fs');

const BIN_PACKAGES = {
  tsc: 'typescript',
  prisma: 'prisma',
  vite: 'vite',
  vitest: 'vitest',
  tsx: 'tsx',
  nest: '@nestjs/cli',
  concurrently: 'concurrently',
  eslint: 'eslint',
};

const [bin, ...args] = process.argv.slice(2);
const pkgName = BIN_PACKAGES[bin];
if (!pkgName) {
  console.error(`scripts/bin.cjs: unknown bin "${bin}". Known: ${Object.keys(BIN_PACKAGES).join(', ')}`);
  process.exit(2);
}
const pkgJsonPath = require.resolve(`${pkgName}/package.json`, { paths: [process.cwd(), __dirname] });
const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
const rel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin[bin];
const result = spawnSync(process.execPath, [join(dirname(pkgJsonPath), rel), ...args], { stdio: 'inherit' });
process.exit(result.status ?? 1);
