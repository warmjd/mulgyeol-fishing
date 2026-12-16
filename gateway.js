// 🏘️ 물결마을 여러 마을 (2026-12-16 · 조돌맹 「서로 모르는 사람들 · 순위 · 모든 게 따로 · 채널이 늘어나도」)
// - 이 파일이 바깥 문(PORT)을 맡고, 마을마다 server.js를 따로 하나씩 켜요 (MG_CHILD=1 · MG_VILLAGE=n · 127.0.0.1 안쪽 포트).
// - 마을끼리는 아무것도 나누지 않아요: 계정 · 저장 · 순위 · 깃발 · 땅 · 게시판 · 마을 기록 모두 따로 (DB는 같은 표 · 키 앞에 'v2:' 처럼 마을 번호).
// - 어느 마을로 보낼지는 처음 로그인 글 하나만 보고 정해요: 이미 있는 아이디면 그 마을 · 새 이웃은 초대 코드(V2xxxxx = 2번 마을) · 아니면 1번 마을.
//   그 뒤 메시지는 그대로 이어 주기만 해요. 로그인이 실패하면 다시 고를 수 있게 이어 둔 것을 끊어요.
// - 운영자(ADMINS)는 로그인 글에 vg(가고 싶은 마을)를 실어 보내면, 1번 마을 비밀번호를 확인하고 그 마을로 보내요.
'use strict';
const http = require('http');
const { fork } = require('child_process');
const path = require('path');
const { WebSocketServer, WebSocket } = require('ws');

const PORT = +process.env.PORT || 3000;
const BASE = +process.env.MG_BASE_PORT || 20000 + (PORT % 1000) * 10;   // 안쪽 포트 (마을 n → BASE + n)
const ADMINS = new Set((process.env.ADMINS || '조돌맹').split(',').map(x => x.trim().toLowerCase()).filter(Boolean));
const KIDS = new Map();   // 마을 번호 -> { proc, port, ready, wait: [] }
const DIR = new Map();    // 아이디(소문자) -> 마을 번호 (한 번 찾으면 기억)
let qid = 1; const Q = new Map();

function ask(n, op, o, ms) {   // 마을 서버에 물어보기 (IPC)
  const k = KIDS.get(n); if (!k || !k.proc || !k.proc.connected) return Promise.resolve(null);
  return new Promise(res => { const id = qid++; const t = setTimeout(() => { Q.delete(id); res(null); }, ms || 8000); Q.set(id, v => { clearTimeout(t); res(v); }); try { k.proc.send(Object.assign({ op, id }, o || {})); } catch (e) { clearTimeout(t); Q.delete(id); res(null); } });
}
function spawn(n) {
  if (KIDS.has(n) && KIDS.get(n).proc) return;
  const port = BASE + n, k = KIDS.get(n) || { port, ready: false, wait: [] }; k.port = port; KIDS.set(n, k);
  const env = Object.assign({}, process.env, { MG_CHILD: '1', MG_VILLAGE: String(n), PORT: String(port) });
  const proc = fork(path.join(__dirname, 'server.js'), [], { env, stdio: 'inherit', execArgv: ['--max-old-space-size=' + (n === 1 ? 220 : 160)] });
  k.proc = proc; k.ready = false;
  proc.on('message', m => {
    if (!m) return;
    if (m.op === 'reply' && Q.has(m.id)) { const f = Q.get(m.id); Q.delete(m.id); f(m.v); return; }
    if (m.op === 'ready') { k.ready = true; const w = k.wait; k.wait = []; w.forEach(f => f()); console.log('🏘️ ' + n + '번 마을 열렸어요 (포트 ' + port + ')'); if (n === 1) { bootOthers(); if (!server.listening) server.listen(PORT, () => console.log('🏘️ 물결마을 문 열림: 포트 ' + PORT + ' · 마을 서버는 ' + BASE + '+n')); } return; }
    if (m.op === 'spawn') { const v = m.n | 0; if (v > 1) spawn(v); return; }
    if (m.op === 'stats') { try { proc.send({ op: 'reply', id: m.id, v: stats() }); } catch (e) { } return; }
    if (m.op === 'mkinv') { ask(m.n | 0, 'mkinv', { k: m.k, by: m.by, f: m.f }).then(v => { try { proc.send({ op: 'reply', id: m.id, v }); } catch (e) { } }); return; }
  });
  proc.on('exit', code => { k.proc = null; k.ready = false; if (STOP) return; console.warn('🏘️ ' + n + '번 마을 서버가 멈췄어요 (' + code + ') · 2초 뒤 다시 켜요'); setTimeout(() => spawn(n), 2000); });
}
function ready(n) { const k = KIDS.get(n); if (!k) return Promise.resolve(false); if (k.ready) return Promise.resolve(true); return new Promise(r => { const t = setTimeout(() => r(false), 30000); k.wait.push(() => { clearTimeout(t); r(true); }); }); }
async function bootOthers() { const l = await ask(1, 'vlist', {}, 40000); for (const v of (Array.isArray(l) ? l : [])) if ((v.n | 0) > 1) spawn(v.n | 0); }
function stats() { const o = {}; for (const c of CONN) if (c.v && c.locked) o[c.v] = (o[c.v] | 0) + 1; return o; }

/* ---------- HTTP: 첫 화면 · /version · /backup → 1번 마을 (백업은 ?v=n 마을) ---------- */
const server = http.createServer((req, res) => {
  let v = 1; const mv = /[?&]v=(\d+)/.exec(req.url || ''); if (mv && KIDS.has(+mv[1])) v = +mv[1];
  const k = KIDS.get(v);
  const fail = () => { if (!res.headersSent) res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '3' }); res.end('마을을 깨우는 중이에요. 잠시 뒤 새로고침해 주세요.'); };
  if (!k || !k.ready) return fail();
  const pr = http.request({ host: '127.0.0.1', port: k.port, method: req.method, path: req.url, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  pr.on('error', fail); req.pipe(pr);
});

/* ---------- 웹소켓: 처음 로그인 글로 마을을 골라 이어 줘요 ---------- */
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 512 * 1024, perMessageDeflate: { threshold: 600, zlibDeflateOptions: { level: 6 }, serverNoContextTakeover: false, clientNoContextTakeover: true } });
const CONN = new Set();
const invVillage = inv => { const k = String(inv || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, ''); const m = /^V(\d{1,3})[A-Z2-9]{5}$/.exec(k); return m ? +m[1] : 0; };
async function route(m) {
  const key = String(m.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const vg = m.vg | 0;
  if (vg > 1 && ADMINS.has(key) && KIDS.has(vg)) { const ok = await ask(1, 'auth', { key, code: String(m.code || '') }); if (ok) return { v: vg, adm: 1 }; }
  if (ADMINS.has(key)) return { v: 1 };   /* 운영자 이름은 고르지 않으면 늘 1번 마을 (다른 마을의 같은 이름 계정은 vg로만) */
  if (DIR.has(key) && KIDS.has(DIR.get(key))) return { v: DIR.get(key) };
  const vs = [...KIDS.keys()].sort((a, b) => a - b);
  const has = await Promise.all(vs.map(v => ask(v, 'has', { key }).then(r => r ? v : 0)));
  const f = has.find(x => x); if (f) { DIR.set(key, f); return { v: f }; }
  const iv = invVillage(m.inv); if (iv && KIDS.has(iv)) return { v: iv };
  return { v: 1 };
}
wss.on('connection', (cws) => {
  const c = { cws, up: null, v: 0, locked: false, busy: false, buf: [] }; CONN.add(c); cws.alive = true;
  cws.on('pong', () => { cws.alive = true; });
  const toUp = (data, bin) => { if (c.up && c.up.readyState === 1) c.up.send(data, { binary: bin }); else c.buf.push([data, bin]); };
  const unhook = () => { const u = c.up; c.up = null; c.v = 0; c.buf = []; if (u) { u.removeAllListeners('close'); try { u.close(); } catch (e) { } } };
  const hook = async (first, bin, m) => {
    c.busy = true; let r = { v: 1 };
    try { r = await route(m); } catch (e) { }
    await ready(r.v);
    if (cws.readyState !== 1) { c.busy = false; return; }
    const k = KIDS.get(r.v); if (!k || !k.ready) { c.busy = false; try { cws.send(JSON.stringify({ t: 'login_fail', msg: '마을을 깨우는 중이에요. 잠시 뒤에 다시 시도해 주세요.' })); } catch (e) { } return; }
    const up = new WebSocket('ws://127.0.0.1:' + k.port + '/ws', { headers: { 'x-mg-adm': r.adm ? '1' : '0' }, perMessageDeflate: false, maxPayload: 4 * 1024 * 1024 });
    c.up = up; c.v = r.v; c.adm = !!r.adm; c.buf.unshift([first, bin]);
    up.on('open', () => { const b = c.buf; c.buf = []; for (const [d, bi] of b) up.send(d, { binary: bi }); c.busy = false; });
    up.on('message', (d, bi) => {
      if (!c.locked) { let o = null; try { o = JSON.parse(d); } catch (e) { }
        if (o && o.t === 'login_ok') { c.locked = true; if (!c.adm) DIR.set(String(o.name || '').toLowerCase(), c.v); }
        if (o && o.t === 'login_fail') { if (cws.readyState === 1) cws.send(d, { binary: bi }); if (c.up === up) unhook(); return; } }
      if (cws.readyState === 1) cws.send(d, { binary: bi });
    });
    up.on('close', () => { if (c.up !== up) return; if (c.locked) try { cws.close(); } catch (e) { } else unhook(); });
    up.on('error', () => { });
  };
  cws.on('message', (data, bin) => {
    cws.alive = true;
    if (c.up) return toUp(data, bin);
    if (c.busy) return c.buf.push([data, bin]);
    let m = null; try { m = JSON.parse(data); } catch (e) { return; }
    if (!m || m.t !== 'login') return;   // 로그인 전엔 다른 글은 마을 서버도 무시해요
    hook(data, bin, m);
  });
  cws.on('close', () => { CONN.delete(c); const u = c.up; c.up = null; if (u) try { u.close(); } catch (e) { } });
  cws.on('error', () => { });
});
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; try { ws.ping(); } catch (e) { } } }, 30000);

/* ---------- 끄기: 마을 서버마다 남은 저장을 마저 쓰게 기다려요 ---------- */
let STOP = false;
function shutdown() {
  if (STOP) return; STOP = true; console.log('🏘️ 끄는 중: 마을 서버들이 저장을 마치길 기다려요');
  const ps = [...KIDS.values()].map(k => k.proc).filter(Boolean);
  let left = ps.length; if (!left) process.exit(0);
  for (const p of ps) { p.once('exit', () => { if (--left <= 0) process.exit(0); }); try { p.kill('SIGTERM'); } catch (e) { } }
  setTimeout(() => process.exit(0), 9000);
}
process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);

spawn(1);   /* 1번 마을이 준비되면 문을 열어요 (배포 중 잠깐 「깨우는 중」 화면이 안 보이게) */
