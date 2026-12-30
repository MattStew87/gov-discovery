import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [major, minor] = process.versions.node.split('.').map(Number);
const npm = process.env.npm_execpath;
const restore = 'npm ci --include=dev --ignore-scripts';
function stop(message) {
  console.error('\n' + message);
  process.exit(1);
}

if (major < 22 || (major === 22 && minor < 16)) {
  stop(
    'Gov Discovery requires Node.js 22.16 or newer. Install Node.js LTS from https://nodejs.org/en/download and restart your terminal.',
  );
}
if (!npm) stop('Run npm start in the Gov Discovery folder.');

if (!existsSync('node_modules')) {
  console.log('First launch · Installing the packages pinned in package-lock.json…');
  try {
    execFileSync(
      process.execPath,
      [npm, 'ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'],
      { stdio: 'inherit', windowsHide: true },
    );
  } catch {
    stop(`Installation failed. Check your internet connection, run "${restore}", then run "npm start".`);
  }
}

function manifest(file) {
  return JSON.parse(readFileSync(file, 'utf8'));
}
const { dependencies, devDependencies } = manifest('package.json');
for (const [name, version] of Object.entries({ ...dependencies, ...devDependencies })) {
  let installed;
  try {
    installed = manifest(join('node_modules', name, 'package.json')).version;
  } catch {}
  if (installed !== version) stop(`Packages need updating. Run "${restore}", then run "npm start".`);
}

console.log('Preparing the local workspace…');
try {
  execFileSync(process.execPath, [npm, 'run', 'build', '--silent'], { stdio: 'pipe', windowsHide: true });
} catch {
  stop(
    `The interface could not be built. Run "npm run build" for details. To reinstall packages, run "${restore}".`,
  );
}
