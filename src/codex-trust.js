'use strict';
/*
 * Marks Agent Pet's own Codex hooks as trusted.
 *
 * Codex only runs a hook from hooks.json after the user has trusted it once
 * (Codex's /hooks screen). That screen talks to `codex app-server` over stdio
 * JSON-RPC: `hooks/list` reports each hook's key, current hash and trust
 * status, and `config/batchWrite` stores `hooks.state.<key>.trusted_hash` in
 * the user's config.toml. We do the same, through Codex itself, so we never
 * compute Codex's hash on our own.
 *
 * Only hooks that are ours (command contains "/.agent-pet/") and come from the
 * user's own hooks.json are trusted. Nothing else in Codex's config is touched.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const IS_WIN = process.platform === 'win32';
const MARK = '/.agent-pet/';
const slash = (p) => String(p || '').replace(/\\/g, '/');
const samePath = (a, b) => {
  const x = slash(a).replace(/\/+$/, '');
  const y = slash(b).replace(/\/+$/, '');
  return IS_WIN ? x.toLowerCase() === y.toLowerCase() : x === y;
};

function firstOnPath(names) {
  for (const name of names) {
    try {
      const out = execFileSync(IS_WIN ? 'where' : 'which', [name], {
        encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });
      const hit = out.split(/\r?\n/).map((s) => s.trim()).find((s) => s && fs.existsSync(s));
      if (hit) return hit;
    } catch (_) { /* not found */ }
  }
  return null;
}

/** The Codex desktop app ships its own codex binary. */
function desktopCodex(home) {
  if (IS_WIN) {
    try {
      const dir = execFileSync('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-Command',
        '(Get-AppxPackage -Name OpenAI.Codex | Select-Object -First 1).InstallLocation',
      ], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], timeout: 15000 }).trim();
      const exe = dir && path.join(dir, 'app', 'resources', 'codex.exe');
      if (exe && fs.existsSync(exe)) return exe;
    } catch (_) { /* no Store app */ }
    return null;
  }
  const candidates = [
    '/Applications/Codex.app/Contents/Resources/codex',
    path.join(home, 'Applications', 'Codex.app', 'Contents', 'Resources', 'codex'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

/** Finds a codex executable. Apps started from Finder/Explorer may have a short PATH, so look in the usual places too. */
function findCodex(home = os.homedir()) {
  if (process.env.AGENT_PET_CODEX && fs.existsSync(process.env.AGENT_PET_CODEX)) return process.env.AGENT_PET_CODEX;
  const onPath = firstOnPath(IS_WIN ? ['codex.cmd', 'codex.exe'] : ['codex']);
  if (onPath) return onPath;
  const usual = IS_WIN
    ? [path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'npm', 'codex.cmd')]
    : ['/opt/homebrew/bin/codex', '/usr/local/bin/codex', path.join(home, '.local', 'bin', 'codex'), path.join(home, '.npm-global', 'bin', 'codex')];
  return usual.find((p) => fs.existsSync(p)) || desktopCodex(home);
}

/** Minimal JSON-RPC client for `codex app-server` (one JSON object per line). */
function startAppServer(exe, timeoutMs) {
  // .cmd/.bat files can only be started through a shell; the command line is fixed, nothing user-supplied.
  const viaShell = IS_WIN && /\.(cmd|bat)$/i.test(exe);
  const child = viaShell
    ? spawn(`"${exe}" app-server`, { shell: true, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    : spawn(exe, ['app-server'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });

  const pending = new Map();
  let nextId = 1;
  let buf = '';
  let stderr = '';
  let dead = null;

  const failAll = (err) => {
    dead = dead || err;
    for (const { reject } of pending.values()) reject(dead);
    pending.clear();
  };
  child.on('error', (e) => failAll(new Error(`codex를 실행하지 못했습니다: ${e.message}`)));
  child.on('exit', (code) => failAll(new Error(`codex app-server가 종료됐습니다 (code ${code}) ${stderr.trim().split(/\r?\n/).pop() || ''}`.trim())));
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch (_) { continue; }
      const waiter = msg.id != null && pending.get(msg.id);
      if (!waiter || (msg.result === undefined && msg.error === undefined)) continue; // notifications, server requests
      pending.delete(msg.id);
      if (msg.error) waiter.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else waiter.resolve(msg.result);
    }
  });

  const write = (obj) => { if (!dead) child.stdin.write(`${JSON.stringify(obj)}\n`); };
  const request = (method, params) => new Promise((resolve, reject) => {
    if (dead) return reject(dead);
    const id = nextId++;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`codex 응답 시간 초과 (${method})`));
    }, timeoutMs);
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v); },
      reject: (e) => { clearTimeout(timer); reject(e); },
    });
    write({ id, method, params });
  });
  const notify = (method, params) => write(params === undefined ? { method } : { method, params });
  const close = () => {
    try { child.stdin.end(); } catch (_) { /* ignore */ }
    if (child.exitCode === null) {
      if (IS_WIN && child.pid) {
        try { execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' }); } catch (_) { /* gone */ }
      } else {
        child.kill();
      }
    }
  };
  return { request, notify, close };
}

async function listOurHooks(rpc, hooksFile, home) {
  const res = await rpc.request('hooks/list', { cwds: [home] });
  const byKey = new Map();
  for (const entry of (res && res.data) || []) {
    for (const h of entry.hooks || []) {
      const ours = slash(h.command).toLowerCase().includes(MARK)
        && h.source === 'user'
        && samePath(h.sourcePath, hooksFile);
      if (ours && h.key && h.currentHash) byKey.set(h.key, h);
    }
  }
  return [...byKey.values()];
}

/**
 * trustCodexHooks({ hooksFile, home, timeoutMs }) ->
 *   { ok, trusted, already, message }
 * Never throws: failures come back as ok=false with a message for the user.
 */
async function trustCodexHooks({ hooksFile, home = os.homedir(), timeoutMs = 20000 } = {}) {
  const exe = findCodex(home);
  if (!exe) return { ok: false, trusted: 0, already: 0, message: 'codex 실행 파일을 찾지 못했습니다' };

  let rpc;
  try {
    rpc = startAppServer(exe, timeoutMs);
    await rpc.request('initialize', { clientInfo: { name: 'agent-pet', title: 'Agent Pet', version: '1' } });
    rpc.notify('initialized');

    const ours = await listOurHooks(rpc, hooksFile, home);
    if (!ours.length) return { ok: false, trusted: 0, already: 0, message: 'Codex가 Agent Pet 훅을 찾지 못했습니다' };

    const todo = ours.filter((h) => h.trustStatus !== 'trusted');
    if (!todo.length) return { ok: true, trusted: 0, already: ours.length, message: '이미 승인되어 있습니다' };

    await rpc.request('config/batchWrite', {
      edits: [{
        keyPath: 'hooks.state',
        value: Object.fromEntries(todo.map((h) => [h.key, { trusted_hash: h.currentHash }])),
        mergeStrategy: 'upsert',
      }],
      reloadUserConfig: true,
    });

    const after = await listOurHooks(rpc, hooksFile, home);
    const stillUntrusted = after.filter((h) => h.trustStatus !== 'trusted');
    if (stillUntrusted.length) {
      return { ok: false, trusted: todo.length - stillUntrusted.length, already: ours.length - todo.length, message: `${stillUntrusted.length}개 훅이 승인되지 않았습니다` };
    }
    return { ok: true, trusted: todo.length, already: ours.length - todo.length, message: `훅 ${todo.length}개를 승인했습니다` };
  } catch (e) {
    return { ok: false, trusted: 0, already: 0, message: e.message };
  } finally {
    if (rpc) rpc.close();
  }
}

module.exports = { trustCodexHooks, findCodex };
