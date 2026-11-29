import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { autorunEvents, PORT, queueAutorunJob, startServer } from './server.mjs';
import { findChrome } from './find-chrome.mjs';

const root = resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const flag = name => argv.includes(name);
const option = name => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const names = (
  argv.find(a => !a.startsWith('--') && !['--args', '--timeout', '--scale'].includes(argv[argv.indexOf(a) - 1])) ?? ''
)
  .split(',')
  .filter(Boolean);
if (!names.length) {
  console.error('usage: node fixtures/autorun.mjs <check>[,<check>...] [--args <json>] [--headful] [--no-build]');
  process.exit(2);
}
const args = option('--args') ? JSON.parse(option('--args')) : {};
const timeoutMs = Number(option('--timeout') ?? 300) * 1000;
const base = `http://localhost:${PORT}`;
const productPermissions = flag('--product-permissions');
const outDir = join(root, '.output', productPermissions ? 'autorun-product' : 'autorun');

if (!flag('--no-build')) {
  execFileSync('corepack', ['pnpm', 'exec', 'wxt', 'build'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: { ...process.env, WXT_AUTORUN_URL: base, ...(productPermissions ? { WXT_PRODUCT_PERMISSIONS: '1' } : {}) },
  });
}

const server = await startServer();
queueAutorunJob({ checks: names.map(name => ({ name, args })) });

const profile = mkdtempSync(join(tmpdir(), 'nb3-autorun-'));
const chromeArgs = [
  `--user-data-dir=${profile}`,
  `--load-extension=${outDir}`,
  `--disable-extensions-except=${outDir}`,
  '--use-mock-keychain',
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-search-engine-choice-screen',
  '--enable-logging=stderr',
  '--v=0',
  '--window-size=1280,900',
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  '--lang=en-US',
  '--accept-lang=en-US',
  ...(option('--scale') ? [`--force-device-scale-factor=${option('--scale')}`] : []),
  ...(flag('--headful') ? [] : ['--headless=new']),
  ...(flag('--real-ua')
    ? [
        '--user-agent=Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36',
      ]
    : []),
  'about:blank',
];
const chrome = spawn(findChrome(), chromeArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
const consoleLines = [];
chrome.stderr.setEncoding('utf8');
chrome.stderr.on('data', chunk => {
  for (const line of chunk.split('\n')) {
    const m = /:CONSOLE[^\]]*\] "(.*)", source: (.*)$/.exec(line);
    if (m && m[2].startsWith('chrome-extension://')) {
      consoleLines.push(m[1]);
      if (flag('--verbose')) console.log('  [console]', m[1]);
    }
  }
});

autorunEvents.on('progress', report => {
  console.log(`${report.ok ? 'PASS' : 'FAIL'} ${report.name} (${report.durationMs} ms)`);
  if (!report.ok) console.log(report.error);
});

const result = await new Promise(resolveResult => {
  const timer = setTimeout(() => resolveResult({ timedOut: true, reports: [] }), timeoutMs);
  autorunEvents.once('report', body => {
    clearTimeout(timer);
    resolveResult({ timedOut: false, ...body });
  });
  chrome.once('exit', code => {
    clearTimeout(timer);
    resolveResult({ timedOut: false, exited: code, reports: [] });
  });
});

const exited = new Promise(r => (chrome.exitCode !== null ? r() : chrome.once('exit', r)));
chrome.kill();
await exited;
server.close();
try {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
} catch {
  // A leftover temporary profile is harmless.
}

const resultsDir = join(root, 'fixtures', '.results');
mkdirSync(resultsDir, { recursive: true });
const label =
  names.join('+').length <= 120 ? names.join('+') : `${names.slice(0, 3).join('+')}+${names.length - 3}-more`;
const file = join(resultsDir, `${new Date().toISOString().replace(/[:.]/g, '-')}-${label}.json`);
let imageCount = 0;
const extractImages = value => {
  if (typeof value === 'string' && value.startsWith('data:image/png;base64,')) {
    const png = file.replace(/\.json$/, `-${++imageCount}.png`);
    writeFileSync(png, Buffer.from(value.slice('data:image/png;base64,'.length), 'base64'));
    return png;
  }
  if (Array.isArray(value)) return value.map(extractImages);
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, extractImages(v)]));
  return value;
};
writeFileSync(file, JSON.stringify(extractImages({ names, args, ...result, console: consoleLines }), null, 2));
console.log(`results: ${file}`);
if (result.timedOut) console.log('TIMEOUT: no report from the extension');
const failed = result.timedOut || !result.reports.length || result.reports.some(r => !r.ok);
process.exit(failed ? 1 : 0);
