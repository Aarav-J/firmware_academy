import { spawnSync } from 'node:child_process';

// Keep node:test integration tests and Vitest unit tests in their own runners.
// `npm test -- src/...test.ts` targets just the requested frontend unit spec.
const args = process.argv.slice(2);
const unitOnly = args.some(arg => arg.replaceAll('\\', '/').startsWith('src/'));
if (args.length && !unitOnly) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--test', ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exit(result.status ?? 1);
}
const runners = unitOnly ? ['test:unit'] : ['test:node', 'test:unit'];
for (const runner of runners) {
  const result = spawnSync('npm', ['run', runner, '--', ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
