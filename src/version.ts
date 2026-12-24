// package.json is the only place the version is written; release-please bumps it.
// Resolves the same from src/ (tsx) and dist/ (build) because both sit next to package.json.
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };

export const SERVER_VERSION = pkg.version;
