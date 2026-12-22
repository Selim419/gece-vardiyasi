// node tests/net-browser.mjs net|voice|mic|real
// Headless Chrome through the DevTools protocol. net, voice and mic use the local signalling
// server (nothing leaves this machine); real uses the public PeerJS server once.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serve } from './net-signal.mjs';
import { netScenario, voiceScenario, micScenario, realScenario } from './net-scenarios.mjs';

const mode = process.argv[2] || 'net', PORT = 8770, DEBUG = 9801;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const server = await serve(PORT);
const profile = mkdtempSync(join(tmpdir(), 'net-test-'));
const flags = ['--headless=new', '--remote-debugging-port=' + DEBUG, '--user-data-dir=' + profile, '--autoplay-policy=no-user-gesture-required', '--no-first-run'];
if (mode === 'voice' || mode === 'mic') flags.push('--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream');
if (mode !== 'real') flags.push('--disable-features=WebRtcHideLocalIpsWithMdns');
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [...flags, 'about:blank'], { stdio: 'ignore' });

async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const waiting = {};
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) waiting[m.id]?.(m);
    else if (m.method === 'Runtime.exceptionThrown') console.log('PAGE EXCEPTION', m.params.exceptionDetails.exception?.description?.slice(0, 300));
    else if (m.method === 'Runtime.consoleAPICalled' && /error|warn/.test(m.params.type)) console.log('page', m.params.type, m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 200));
  };
  return { send: (method, params = {}) => new Promise(r => { waiting[++id] = r; ws.send(JSON.stringify({ id, method, params })); }) };
}

let version;
for (let i = 0; i < 60 && !version; i++) { await sleep(200); try { version = await (await fetch(`http://127.0.0.1:${DEBUG}/json/version`)).json(); } catch { } }
const browser = await connect(version.webSocketDebuggerUrl);

async function openTab() {
  const { result } = await browser.send('Target.createTarget', { url: `http://127.0.0.1:${PORT}/tests/net-page.html` });
  const targets = await (await fetch(`http://127.0.0.1:${DEBUG}/json`)).json();
  const page = await connect(targets.find(t => t.id === result.targetId).webSocketDebuggerUrl);
  await page.send('Runtime.enable');
  const run = async (fn, ...args) => {
    const { result: r } = await page.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  for (let i = 0; i < 50; i++) { if (await run(() => !!window.T)) break; await sleep(100); }
  return { run, page, close: () => browser.send('Target.closeTarget', { targetId: result.targetId }) };
}

let failed = 0;
const check = (ok, label, detail = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', label, detail === '' ? '' : JSON.stringify(detail)); };
const finish = async code => {
  try { await Promise.race([browser.send('Browser.close'), sleep(2000)]); } catch { }
  await sleep(500);
  chrome.kill();
  server.close();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch { }
  process.exit(code);
};
const watchdog = setTimeout(() => { console.log('FAIL timed out'); finish(1); }, 52000);
try {
  const options = mode === 'real' ? { config: { iceServers: [] } }
    : { host: '127.0.0.1', port: PORT, path: '/', secure: false, config: { iceServers: [] } };
  await { net: netScenario, voice: voiceScenario, mic: micScenario, real: realScenario }[mode]({ openTab, check, sleep, server, options });
} catch (e) { failed++; console.log('FAIL', e.message); }
clearTimeout(watchdog);
console.log(failed ? `${failed} failed` : 'all passed');
await finish(failed ? 1 : 0);
