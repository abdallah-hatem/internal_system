// npm treats a dropped download of an optional package as "not needed" and says nothing. The compiled
// pieces (Next's compiler, sharp's picture library) are optional packages, so an install can look fine
// and lack them: a whole release failed on it (2026-12-28). Run in the app's folder after npm ci; it
// fails when a piece the lockfile has for this machine is missing, so `again` installs once more.
// `--prod`: the install left out the development packages.
import { existsSync, readFileSync } from 'node:fs';

export function missingPieces(packages, { os, cpu, prod = false, exists }) {
  const fits = (list, value) => !list || list.includes(value);
  return Object.entries(packages)
    .filter(([path, p]) => p.optional && (p.os || p.cpu) && fits(p.os, os) && fits(p.cpu, cpu)
      && !(prod && (p.dev || p.devOptional))
      // The images are Debian (glibc); the musl twins are never installed there.
      && !/musl/.test(path))
    .map(([path]) => path)
    .filter((path) => !exists(path));
}

if (process.argv[1]?.endsWith('check-install.mjs')) {
  const { packages } = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const missing = missingPieces(packages, {
    os: process.platform, cpu: process.arch, prod: process.argv.includes('--prod'),
    exists: (path) => existsSync(`${path}/package.json`),
  });
  if (missing.length) {
    console.error(`npm left out: ${missing.join(', ')}`);
    process.exit(1);
  }
}
