import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { check, InputError } from '../../records.mjs';

const directory = fileURLToPath(new URL('.', import.meta.url));
const entry = join(directory, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');

export function localCodex() {
  return existsSync(entry) ? { command: process.execPath, args: [entry] } : null;
}

export async function installCodex(signal) {
  const npm = process.env.npm_execpath;
  check(npm && existsSync(npm), 'Start Gov Discovery with npm start, then retry.');
  check(
    existsSync(join(directory, 'package-lock.json')) && existsSync(join(directory, 'package.json')),
    'Missing Codex setup files. Extract the full project folder and restart.',
  );
  try {
    await promisify(execFile)(
      process.execPath,
      [npm, 'ci', '--prefix', directory, '--include=optional', '--ignore-scripts', '--no-fund', '--no-audit'],
      {
        cwd: directory,
        signal,
        timeout: 300000,
        windowsHide: true,
      },
    );
  } catch {
    throw new InputError(
      'Codex installation failed. Check your internet connection, write access and disk space, then try again.',
    );
  }
  check(localCodex(), 'Codex did not install. Try the manual installation guide.');
}
