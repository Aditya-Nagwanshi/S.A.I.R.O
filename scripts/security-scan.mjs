#!/usr/bin/env node
/**
 * S.A.I.R.O. release security scan.
 *
 * Fails the build if server-side secrets leak into the production frontend,
 * if environment hygiene regresses, or if obviously unsafe deployment settings
 * are present. Secret values are read but never printed.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const warnings = [];
const passes = [];

function fail(message) {
  failures.push(message);
}

function warn(message) {
  warnings.push(message);
}

function ok(message) {
  passes.push(message);
}

function read(relativePath) {
  return readFileSync(path.join(root, relativePath), 'utf8');
}

function readIfExists(relativePath) {
  const absolute = path.join(root, relativePath);
  return existsSync(absolute) ? readFileSync(absolute, 'utf8') : null;
}

function parseEnvFile(content) {
  const result = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const separator = trimmed.indexOf('=');
    if (separator < 0) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function walk(directory, files = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute, files);
    else if (entry.isFile()) files.push(absolute);
  }
  return files;
}

const TEXT_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.js',
  '.mjs',
  '.cjs',
  '.jsx',
  '.ts',
  '.tsx',
  '.css',
  '.json',
  '.svg',
  '.map',
  '.txt',
  '.xml',
  '.webmanifest',
]);

function isTextCandidate(file) {
  return TEXT_EXTENSIONS.has(path.extname(file).toLowerCase());
}

// ---------------------------------------------------------------------------
// 1. Required release artefacts
// ---------------------------------------------------------------------------
for (const artefact of [
  'backend/.env.example',
  'backend/package.json',
  'frontend/package.json',
  'frontend/index.html',
  'LICENSE',
  'README.md',
]) {
  if (existsSync(path.join(root, artefact))) ok(`required artefact present: ${artefact}`);
  else fail(`missing required artefact: ${artefact}`);
}

// ---------------------------------------------------------------------------
// 2. Environment hygiene
// ---------------------------------------------------------------------------
const gitignore = readIfExists('.gitignore') ?? '';
if (/^\.env$/m.test(gitignore)) ok('.gitignore ignores .env');
else fail('.gitignore does not ignore .env');

if (/^!\.env(?!\.example)$/m.test(gitignore)) {
  fail('.gitignore re-includes .env; secrets could be committed');
}

const example = readIfExists('backend/.env.example');
if (example) {
  const values = parseEnvFile(example);
  if (!values.GEMINI_API_KEY) {
    fail('backend/.env.example is missing GEMINI_API_KEY');
  } else if (/^AIza/.test(values.GEMINI_API_KEY) && values.GEMINI_API_KEY.length > 30) {
    fail('backend/.env.example appears to contain a real Gemini key');
  } else {
    ok('backend/.env.example uses a placeholder Gemini key');
  }

  if (!values.SESSION_SECRET || !/replace|change|generate/i.test(values.SESSION_SECRET)) {
    warn('backend/.env.example SESSION_SECRET does not look like a placeholder');
  } else {
    ok('backend/.env.example uses a placeholder session secret');
  }

  if ((values.CORS_ORIGINS ?? '').includes('*')) {
    fail('backend/.env.example allows wildcard CORS');
  } else {
    ok('backend/.env.example lists explicit CORS origins');
  }

  if (!values.ACCESS_CODE) {
    warn(
      'ACCESS_CODE is empty in backend/.env.example — set one for any public deployment',
    );
  }
}

const localEnv = readIfExists('backend/.env');
const localValues = localEnv ? parseEnvFile(localEnv) : {};
if (localEnv) {
  ok('backend/.env exists locally (ignored by git)');
  if (localValues.NODE_ENV !== 'production') {
    ok('local environment is not marked production');
  }
  if (!localValues.ACCESS_CODE) {
    warn('backend/.env has no ACCESS_CODE — acceptable locally, required for public hosting');
  }
} else {
  warn('backend/.env not present; build still works but live voice is unavailable');
}

// ---------------------------------------------------------------------------
// 3. Built frontend must exist and must not contain server secrets
// ---------------------------------------------------------------------------
const distDirectory = path.join(root, 'frontend', 'dist');
if (!existsSync(distDirectory)) {
  fail('frontend/dist is missing — run `npm run build` before the security scan');
} else {
  const files = walk(distDirectory).filter(isTextCandidate);
  const secretFields = [
    ['GEMINI_API_KEY', localValues.GEMINI_API_KEY],
    ['SESSION_SECRET', localValues.SESSION_SECRET],
    ['ACCESS_CODE', localValues.ACCESS_CODE],
  ].filter(([, value]) => typeof value === 'string' && value.length >= 8);

  let leaked = false;
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    for (const [name, value] of secretFields) {
      if (content.includes(value)) {
        fail(`${name} leaked into ${path.relative(root, file)}`);
        leaked = true;
      }
    }
    if (/AIza[0-9A-Za-z_-]{30,}/.test(content)) {
      fail(`Gemini-style API key pattern found in ${path.relative(root, file)}`);
      leaked = true;
    }
    if (/\bGEMINI_API_KEY\b/.test(content)) {
      fail(`GEMINI_API_KEY reference found in built frontend: ${path.relative(root, file)}`);
      leaked = true;
    }
    if (/\bSESSION_SECRET\b/.test(content)) {
      fail(`SESSION_SECRET reference found in built frontend: ${path.relative(root, file)}`);
      leaked = true;
    }
  }
  if (!leaked) {
    ok(`no server-side secret found in ${files.length} built frontend files`);
  }

  const maps = walk(distDirectory).filter((file) => file.endsWith('.map'));
  if (maps.length > 0) {
    warn(`${maps.length} source map(s) present in the production build`);
  } else {
    ok('production build contains no source maps');
  }
}

// ---------------------------------------------------------------------------
// 4. Source-level checks
// ---------------------------------------------------------------------------
const sourceRoots = ['frontend/src', 'backend/src'];
const sourceFiles = sourceRoots
  .filter((directory) => existsSync(path.join(root, directory)))
  .flatMap((directory) => walk(path.join(root, directory)))
  .filter(isTextCandidate);

let sourceLeaks = false;
for (const file of sourceFiles) {
  const content = readFileSync(file, 'utf8');
  if (/import\.meta\.env\.VITE_[A-Z0-9_]*KEY/.test(content)) {
    fail(`frontend reads a VITE_*KEY variable in ${path.relative(root, file)}`);
    sourceLeaks = true;
  }
  if (/AIza[0-9A-Za-z_-]{30,}/.test(content)) {
    fail(`hard-coded Gemini-style key in ${path.relative(root, file)}`);
    sourceLeaks = true;
  }
}
if (!sourceLeaks) ok('no hard-coded API keys or VITE_*KEY reads in source');

const frontendApi = readIfExists('frontend/src/services/api.ts');
if (frontendApi) {
  if (/GEMINI_API_KEY|SESSION_SECRET/.test(frontendApi)) {
    fail('frontend API client references server-only environment variables');
  } else {
    ok('frontend API client references only public endpoints');
  }
}

// ---------------------------------------------------------------------------
// 5. Production configuration sanity
// ---------------------------------------------------------------------------
if (localValues.NODE_ENV === 'production') {
  if (!localValues.SESSION_SECRET || localValues.SESSION_SECRET.length < 32) {
    fail('production SESSION_SECRET must be at least 32 characters');
  }
  if (!localValues.GEMINI_API_KEY) {
    fail('production GEMINI_API_KEY is missing');
  }
  if ((localValues.CORS_ORIGINS ?? '').includes('*')) {
    fail('production CORS_ORIGINS must not contain "*"');
  }
  if (!localValues.ACCESS_CODE) {
    fail('production deployment should set ACCESS_CODE');
  }
  if (/^true$/i.test(localValues.SERVE_FRONTEND ?? '') && !existsSync(distDirectory)) {
    fail('SERVE_FRONTEND is enabled but frontend/dist is missing');
  }
} else {
  ok('production-only config assertions skipped (NODE_ENV is not production)');
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------
console.log('\nS.A.I.R.O. security scan\n');
for (const message of passes) console.log(`  [ok]   ${message}`);
for (const message of warnings) console.log(`  [warn] ${message}`);
for (const message of failures) console.log(`  [fail] ${message}`);

if (failures.length > 0) {
  console.error(`\nSecurity scan failed with ${failures.length} issue(s).\n`);
  process.exit(1);
}

console.log(
  `\nSecurity scan passed (${passes.length} checks, ${warnings.length} warning(s)).\n`,
);
