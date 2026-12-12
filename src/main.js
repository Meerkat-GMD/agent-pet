'use strict';
const { app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, dialog, shell } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { HOST, PORT, HEADER } = require('./shared');
const hooks = require('./hooks-installer');
const focus = require('./focus');
const pkg = require('../package.json');

const NOTIFY_SOURCE = path.join(__dirname, '..', 'hooks', 'notify.js');

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

// ---------------------------------------------------------------- constants
const WIN_W = 260;
const WIN_H = 300;
const TICK_MS = 33;
const WALK_SPEED = 2; // whole pixels per tick, so the window moves in even steps
const RUN_SPEED = 11;
const FOLLOW_DISTANCE = 420; // while alerting, run back to the cursor if it gets this far away

const SOURCE_LABELS = {
  claude: 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  test: '테스트',
};

// ---------------------------------------------------------------- state
let win = null;
let tray = null;
let ignoringMouse = true;
let lastBounds = '';
let lastTrayCount = -1;

const pet = { x: 0, y: 0, dir: 1, state: 'idle', until: 0, vy: 0, grab: { x: 0, y: 0 } };
let alerts = [];

const settings = { sound: true, follow: true, setupDone: false };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try {
    Object.assign(settings, JSON.parse(fs.readFileSync(settingsFile(), 'utf8')));
  } catch (_) { /* first run */ }
}
function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
    fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2));
  } catch (e) { console.error('[agent-pet] save settings failed', e.message); }
}

// ---------------------------------------------------------------- helpers
const now = () => Date.now();
const rand = (a, b) => a + Math.random() * (b - a);
const str = (v, n) => (v == null ? '' : String(v).replace(/\s+/g, ' ').trim().slice(0, n));

function areaAt(x, y) {
  return screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) }).workArea;
}
function groundY(area) { return area.y + area.height - WIN_H; }
function clampX(area, x) { return Math.max(area.x, Math.min(area.x + area.width - WIN_W, x)); }
function sameArea(a, b) { return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height; }

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function push() {
  send('pet:update', {
    state: pet.state,
    dir: pet.dir,
    alert: alerts[0] || null,
    count: alerts.length,
  });
  if (alerts.length !== lastTrayCount) updateTray();
}

function setState(state, ms) {
  pet.state = state;
  pet.until = ms ? now() + ms : 0;
  push();
}

function pickNext() {
  const r = Math.random();
  if (r < 0.55) {
    pet.dir = Math.random() < 0.5 ? -1 : 1;
    setState('walk', rand(3000, 9000));
  } else if (r < 0.87) {
    setState('idle', rand(2000, 6000));
  } else {
    setState('sleep', rand(8000, 20000));
  }
}

function place() {
  const x = Math.round(pet.x);
  const y = Math.round(pet.y);
  const key = `${x},${y}`;
  if (key === lastBounds) return;
  lastBounds = key;
  // setBounds (not setPosition) keeps the size stable when crossing monitors with different DPI.
  win.setBounds({ x, y, width: WIN_W, height: WIN_H });
}

// ---------------------------------------------------------------- movement loop
function tick() {
  if (!win || win.isDestroyed()) return;
  const area = areaAt(pet.x + WIN_W / 2, pet.y + WIN_H / 2);
  const ground = groundY(area);
  const t = now();

  switch (pet.state) {
    case 'walk': {
      pet.x += pet.dir * WALK_SPEED;
      const c = clampX(area, pet.x);
      if (c !== pet.x) { pet.x = c; pet.dir *= -1; push(); }
      pet.y = ground;
      if (t > pet.until) pickNext();
      break;
    }
    case 'idle':
    case 'sleep':
    case 'happy':
      pet.x = clampX(area, pet.x);
      pet.y = ground;
      if (t > pet.until) pickNext();
      break;

    case 'run':
    case 'alert': {
      if (!settings.follow) {
        pet.y = ground;
        if (pet.state === 'run') setState('alert');
        break;
      }
      const cur = screen.getCursorScreenPoint();
      const curArea = screen.getDisplayNearestPoint(cur).workArea;
      if (!sameArea(curArea, area)) {
        // The user is on another monitor: drop in from the top of that screen.
        pet.x = clampX(curArea, cur.x - WIN_W / 2);
        pet.y = curArea.y;
        pet.vy = 0;
        setState('fall');
        break;
      }
      const target = clampX(area, cur.x - WIN_W / 2);
      const dx = target - pet.x;
      if (pet.state === 'run') {
        if (Math.abs(dx) <= RUN_SPEED) {
          pet.x = target;
          setState('alert');
        } else {
          const d = Math.sign(dx);
          if (d !== pet.dir) { pet.dir = d; push(); }
          pet.x += d * RUN_SPEED;
        }
      } else if (Math.abs(dx) > FOLLOW_DISTANCE) {
        setState('run');
      }
      pet.y = ground;
      break;
    }

    case 'fall': {
      pet.vy = Math.min(pet.vy + 1.6, 40);
      pet.y += pet.vy;
      pet.x = clampX(area, pet.x);
      if (pet.y >= ground) {
        pet.y = ground;
        pet.vy = 0;
        send('pet:react', 'land');
        if (alerts.length) setState(settings.follow ? 'run' : 'alert');
        else setState('idle', 1500);
      }
      break;
    }

    case 'drag': {
      const cur = screen.getCursorScreenPoint();
      pet.x = cur.x - pet.grab.x;
      pet.y = cur.y - pet.grab.y;
      break;
    }
  }
  place();
}

// ---------------------------------------------------------------- alerts
function addAlert(ev) {
  const a = {
    id: `${now()}-${Math.random().toString(36).slice(2, 7)}`,
    source: str(ev.source, 24).toLowerCase() || 'unknown',
    kind: ['done', 'question', 'error'].includes(ev.kind) ? ev.kind : 'done',
    title: str(ev.title, 40),
    message: str(ev.message, 180),
    project: str(ev.project, 48),
    sessionId: str(ev.sessionId, 100),
    hostSession: str(ev.hostSession, 100),
    at: now(),
  };
  a.sourceLabel = SOURCE_LABELS[a.source] || a.source;
  if (!a.title) a.title = a.kind === 'question' ? '확인이 필요해요' : a.kind === 'error' ? '작업이 중단됐어요' : '작업 완료!';

  // One entry per conversation (or per tool and project when the tool doesn't say which):
  // a newer event replaces the older one, e.g. "done" after "needs approval"
  // means the approval was already handled.
  const sameSession = (x) => (x.sessionId && a.sessionId ? x.sessionId === a.sessionId : x.project === a.project);
  const i = alerts.findIndex((x) => x.source === a.source && sameSession(x));
  if (i >= 0) alerts.splice(i, 1);
  alerts.push(a);
  if (alerts.length > 30) alerts.shift();

  if (!win.isVisible()) win.showInactive();
  win.setAlwaysOnTop(true, 'screen-saver');
  win.moveTop();

  if (pet.state !== 'drag' && pet.state !== 'fall' && pet.state !== 'alert' && pet.state !== 'run') {
    setState(settings.follow ? 'run' : 'alert');
  } else {
    push();
  }
  send('pet:ring', { kind: a.kind, sound: settings.sound });
  console.log(`[agent-pet] ${a.sourceLabel} / ${a.kind} / ${a.project} / ${a.title}`);
  return a;
}

/** Clicking an alert takes you to the window that sent it, and to its conversation when the app supports that. */
async function openAlert(a) {
  if (a.target) {
    const ok = await focus.activate(a.target);
    if (!ok) console.log(`[agent-pet] could not focus ${a.target.exe || a.target.bundleId || a.target.appPath}`);
  }
  const link = focus.sessionLink(a);
  if (link) await shell.openExternal(link).catch((e) => console.log(`[agent-pet] could not open ${link}: ${e.message}`));
}

function dismissOne() {
  if (!alerts.length) return;
  const a = alerts.shift();
  // Bringing up this window must not count as having seen the other alerts in it
  // (other tabs or conversations): those need the user to come back to it later.
  for (const x of alerts) if (focus.isTargetWindow(x.target, a.target)) x.seenAfter = now() + 2500;
  openAlert(a).catch(() => {});
  send('pet:react', 'happy');
  if (alerts.length) push();
  else setState('happy', 1800);
}

/** Alerts the user has seen without clicking them go away quietly. */
function dismissSeen(seen) {
  if (!seen.length) return;
  alerts = alerts.filter((x) => !seen.includes(x));
  for (const a of seen) console.log(`[agent-pet] seen: ${a.sourceLabel} / ${a.project}`);
  if (alerts.length) push();
  else if (pet.state === 'alert' || pet.state === 'run') setState('idle', 1500);
  else push();
}

/*
 * An alert counts as seen once the user is working in its window: that window
 * has been in front for a moment and they typed or moved the mouse after the
 * alert came in. Merely having the window open when the alert arrives is not
 * enough, so an alert isn't lost while the user is away from the computer.
 * Apps with many conversations in one window (Claude app, Codex app) need the
 * user to switch to that window after the alert: being in it on another
 * conversation doesn't mean they saw this one.
 */
const SEEN_POLL_MS = 700;
const SEEN_DWELL_MS = 1000;
const seenWatch = { busy: false, fgKey: '', fgSince: 0 };

async function checkSeen() {
  if (!alerts.some((a) => a.target)) { seenWatch.fgKey = ''; return; }
  if (seenWatch.busy) return;
  seenWatch.busy = true;
  try {
    const fg = await focus.foreground();
    if (!fg) return;
    const t = now();
    const key = `${fg.hwnd}:${fg.pid}`;
    if (key !== seenWatch.fgKey) {
      // First look since watching started: we don't know when the user got to this window.
      seenWatch.fgSince = seenWatch.fgKey ? t : 0;
      seenWatch.fgKey = key;
      return;
    }
    if (t - seenWatch.fgSince < SEEN_DWELL_MS) return;
    const inputAt = t - fg.idleMs;
    if (inputAt < seenWatch.fgSince - 500) return; // no input since switching to this window
    dismissSeen(alerts.filter((a) => a.target
      && inputAt > a.at
      && focus.isTargetWindow(a.target, fg)
      && (!a.seenAfter || seenWatch.fgSince > a.seenAfter)
      && (!focus.sessionLink(a) || seenWatch.fgSince > a.at)));
  } catch (_) {
    /* best effort */
  } finally {
    seenWatch.busy = false;
  }
}

function dismissAll() {
  if (!alerts.length) return;
  alerts = [];
  send('pet:react', 'happy');
  setState('happy', 1800);
}

// ---------------------------------------------------------------- local HTTP server
function startServer() {
  const server = http.createServer((req, res) => {
    const json = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'GET' && req.url === '/health') {
      return json(200, { ok: true, app: 'agent-pet', pending: alerts.length });
    }
    if (req.method === 'POST' && req.url === '/notify') {
      if (req.headers.origin || req.headers[HEADER] !== '1') return json(403, { ok: false });
      let body = '';
      req.on('data', (c) => {
        body += c;
        if (body.length > 64 * 1024) req.destroy();
      });
      req.on('end', () => {
        let ev;
        try {
          ev = JSON.parse(body || '{}');
        } catch (e) {
          return json(400, { ok: false, error: e.message });
        }
        const a = addAlert(ev);
        // The hook is still alive while it waits for this reply, so its window can be found now.
        if (!focus.supported || !ev.pid) return json(200, { ok: true });
        const limit = new Promise((r) => setTimeout(() => r(null), 3000));
        Promise.race([focus.locate({ pid: ev.pid, wt: ev.wt === true, bundleId: ev.bundleId }), limit])
          .then((t) => { if (t) a.target = t; })
          .catch(() => {})
          .finally(() => json(200, { ok: true, window: Boolean(a.target) }));
      });
      return;
    }
    if (process.env.AGENT_PET_DEBUG && req.method === 'POST' && req.url === '/debug/click' && req.headers[HEADER] === '1') {
      clickPet();
      return json(200, { ok: true, pending: alerts.length });
    }
    if (process.env.AGENT_PET_DEBUG && req.method === 'GET' && req.url.startsWith('/debug/capture')) {
      win.webContents.capturePage().then((img) => {
        const file = path.join(app.getPath('temp'), `agent-pet-${now()}.png`);
        fs.writeFileSync(file, img.toPNG());
        json(200, { file, state: pet.state, bounds: win.getBounds() });
      });
      return;
    }
    json(404, { ok: false });
  });
  server.on('error', (e) => {
    console.error(`[agent-pet] cannot listen on ${HOST}:${PORT}: ${e.message}`);
  });
  server.listen(PORT, HOST, () => console.log(`[agent-pet] listening on http://${HOST}:${PORT}`));
}

// ---------------------------------------------------------------- tray
function makeTrayIcon() {
  // Tiny hamster face drawn procedurally (BGRA, 4x4 supersampled), so no image assets are needed.
  const S = 32;
  const buf = Buffer.alloc(S * S * 4);
  const INK = [29, 26, 26], FUR = [244, 177, 131], BELLY = [255, 246, 232], CHEEK = [232, 103, 107];
  const ell = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
  const sample = (x, y) => {
    if (ell(x, y, 11.5, 17.5, 2, 2.3) <= 1 || ell(x, y, 20.5, 17.5, 2, 2.3) <= 1) return INK;
    const ears = [ell(x, y, 7, 8.5, 5, 4.6), ell(x, y, 25, 8.5, 5, 4.6)];
    const head = ell(x, y, 16, 18.5, 14.6, 12.4);
    if (head <= 1) {
      if (head > 0.7) return INK;
      if (ell(x, y, 16, 24.5, 6.5, 4.5) <= 1) return BELLY;
      if (ell(x, y, 8.2, 22, 2.6, 1.6) <= 1 || ell(x, y, 23.8, 22, 2.6, 1.6) <= 1) return CHEEK;
      return FUR;
    }
    for (const e of ears) {
      if (e <= 1) return e > 0.5 ? INK : CHEEK;
    }
    return null;
  };
  const N = 4;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < N; sy++) {
        for (let sx = 0; sx < N; sx++) {
          const c = sample(x + (sx + 0.5) / N, y + (sy + 0.5) / N);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
        }
      }
      if (!a) continue;
      const i = (y * S + x) * 4;
      // premultiplied alpha
      buf[i] = Math.round(b / (N * N)); buf[i + 1] = Math.round(g / (N * N)); buf[i + 2] = Math.round(r / (N * N));
      buf[i + 3] = Math.round((a / (N * N)) * 255);
    }
  }
  return nativeImage.createFromBitmap(buf, { width: S, height: S, scaleFactor: 2 });
}

// ---------------------------------------------------------------- agent hooks (connect / disconnect)
function findSystemNode() {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['node'], { encoding: 'utf8', windowsHide: true });
    const first = out.split(/\r?\n/)[0].trim();
    return first && fs.existsSync(first) ? first : null;
  } catch (_) {
    return null;
  }
}

/** What the hook launcher runs notify.js with. The packaged app needs no Node.js: it runs itself as node. */
function hookRuntime() {
  if (!app.isPackaged) {
    const node = findSystemNode();
    if (node) return { exe: node, runAsNode: false };
  }
  return { exe: process.execPath, runAsNode: true };
}

function showResults(title, results, connecting) {
  const lines = results.map((r) => `${r.skipped ? '–' : r.ok ? '✓' : '✗'} ${r.label}: ${r.message}`);
  const notes = results.filter((r) => r.ok && !r.skipped && r.note).map((r) => `• ${r.note}`);
  const detail = [...lines];
  if (notes.length) detail.push('', ...notes);
  if (connecting) detail.push('', '이미 열려 있는 에이전트 세션은 다시 시작해야 적용됩니다.');
  dialog.showMessageBox({
    type: results.some((r) => !r.ok && !r.skipped) ? 'warning' : 'info',
    title: 'Agent Pet',
    message: title,
    detail: detail.join('\n'),
    buttons: ['확인'],
  });
}

async function connectTools(ids) {
  const results = await hooks.connect({ ids, runtime: hookRuntime(), notifySource: NOTIFY_SOURCE });
  showResults('에이전트 연결', results, true);
}

/** Codex skips hooks nobody has trusted yet, and a changed hooks.json can make them untrusted again. */
async function keepCodexTrusted() {
  const codex = hooks.status().find((s) => s.id === 'codex');
  if (!codex || !codex.installed) return;
  const t = await hooks.trustCodex();
  console.log(`[agent-pet] codex hook trust: ${t.message}`);
}

function disconnectTools(ids) {
  showResults('에이전트 연결 해제', hooks.uninstall({ ids }), false);
}

function connectionMenu(st) {
  const detected = st.filter((s) => s.detected);
  return [
    ...st.map((s) => ({
      label: !s.detected ? `${s.label} (설치되지 않음)` : s.error ? `${s.label} (설정 파일 오류)` : s.label,
      type: 'checkbox',
      checked: s.installed,
      enabled: s.detected && !s.error,
      click: () => (s.installed ? disconnectTools([s.id]) : connectTools([s.id]).catch((e) => console.error(e))),
    })),
    { type: 'separator' },
    {
      label: '설치된 도구 모두 연결',
      enabled: detected.some((s) => !s.installed && !s.error),
      click: () => connectTools(detected.map((s) => s.id)).catch((e) => console.error(e)),
    },
    {
      label: '모두 연결 해제',
      enabled: st.some((s) => s.installed),
      click: () => disconnectTools(hooks.TOOL_IDS),
    },
  ];
}

async function firstRunSetup() {
  if (settings.setupDone) return;
  const st = hooks.status();
  const candidates = st.filter((s) => s.detected && !s.installed && !s.error);
  if (!candidates.length) {
    if (st.some((s) => s.installed)) { settings.setupDone = true; saveSettings(); }
    return;
  }
  const { response } = await dialog.showMessageBox({
    type: 'question',
    title: 'Agent Pet',
    message: '에이전트와 연결할까요?',
    detail: [
      '이 컴퓨터에서 다음 도구를 찾았습니다.',
      ...candidates.map((s) => `  • ${s.label}`),
      '',
      '연결하면 작업이 끝나거나 질문이 생겼을 때 캐릭터가 점프하면서 알려 줍니다.',
      '각 도구의 설정 파일에 훅을 추가하고, 기존 설정은 그대로 유지하며 백업도 만들어 둡니다.',
      ...(candidates.some((s) => s.id === 'codex')
        ? ['Codex는 새 훅을 승인해야 실행하므로, Agent Pet이 추가한 훅만 Codex에서 승인 상태로 등록합니다.']
        : []),
      '나중에 트레이 메뉴의 "에이전트 연결"에서 언제든 바꿀 수 있습니다.',
    ].join('\n'),
    buttons: ['연결하기', '나중에'],
    defaultId: 0,
    cancelId: 1,
  });
  settings.setupDone = true;
  saveSettings();
  if (response === 0) await connectTools(candidates.map((s) => s.id));
}

// ---------------------------------------------------------------- menu
function buildMenu() {
  const count = alerts.length;
  const loginSupported = app.isPackaged || process.platform === 'win32';
  const st = hooks.status();
  const connected = st.filter((s) => s.installed).length;
  return Menu.buildFromTemplate([
    { label: `Agent Pet ${pkg.version}`, enabled: false },
    { label: count ? `확인하지 않은 알림 ${count}개` : '새 알림 없음', enabled: false },
    { label: '알림 모두 지우기', enabled: count > 0, click: dismissAll },
    { type: 'separator' },
    { label: `에이전트 연결 (${connected}/${st.length})`, submenu: connectionMenu(st) },
    {
      label: '테스트 알림 보내기',
      submenu: [
        { label: 'Claude Code: 작업 완료', click: () => addAlert({ source: 'claude', kind: 'done', title: '작업 완료!', project: 'demo-project', message: '리팩터링을 마쳤고 테스트도 모두 통과했어요.' }) },
        { label: 'Codex: 승인 요청', click: () => addAlert({ source: 'codex', kind: 'question', title: '승인이 필요해요', project: 'api-server', message: 'Bash: npm run migrate' }) },
        { label: 'Antigravity: 질문', click: () => addAlert({ source: 'antigravity', kind: 'question', title: '질문이 있어요', project: 'web-app', message: '색상 테마는 어떤 걸로 할까요?' }) },
      ],
    },
    { type: 'separator' },
    {
      label: '소리', type: 'checkbox', checked: settings.sound,
      click: (m) => { settings.sound = m.checked; saveSettings(); },
    },
    {
      label: '알림이 오면 마우스 커서 쪽으로 달려오기', type: 'checkbox', checked: settings.follow,
      click: (m) => { settings.follow = m.checked; saveSettings(); },
    },
    {
      label: '로그인할 때 자동 실행', type: 'checkbox', enabled: loginSupported,
      checked: loginSupported && app.getLoginItemSettings().openAtLogin,
      click: (m) => {
        app.setLoginItemSettings({
          openAtLogin: m.checked,
          path: process.execPath,
          args: app.isPackaged ? [] : [app.getAppPath()],
        });
      },
    },
    {
      label: '캐릭터 숨기기', type: 'checkbox', checked: !!(win && !win.isVisible()),
      click: (m) => { if (m.checked) win.hide(); else win.showInactive(); },
    },
    { type: 'separator' },
    ...(pkg.homepage ? [{ label: '도움말 / 프로젝트 페이지', click: () => shell.openExternal(pkg.homepage) }] : []),
    { label: 'Agent Pet 종료', click: () => app.quit() },
  ]);
}

function updateTray() {
  lastTrayCount = alerts.length;
  if (!tray) return;
  tray.setToolTip(alerts.length ? `Agent Pet: 알림 ${alerts.length}개` : 'Agent Pet');
}

function createTray() {
  tray = new Tray(makeTrayIcon());
  updateTray();
  // Build the menu on every open so the connection status is always fresh.
  const open = () => tray.popUpContextMenu(buildMenu());
  tray.on('click', open);
  tray.on('right-click', open);
}

// ---------------------------------------------------------------- IPC from renderer
ipcMain.on('pet:hover', (_e, inside) => {
  const ignore = !inside;
  if (ignore === ignoringMouse || !win) return;
  ignoringMouse = ignore;
  win.setIgnoreMouseEvents(ignore, { forward: true });
});
function clickPet() {
  if (alerts.length) dismissOne();
  else {
    send('pet:react', 'poke');
    if (pet.state === 'sleep') setState('idle', 2500);
  }
}
ipcMain.on('pet:click', clickPet);
ipcMain.on('pet:dismiss-all', dismissAll);
ipcMain.on('pet:drag-start', (_e, p) => {
  pet.grab = { x: Number(p && p.x) || WIN_W / 2, y: Number(p && p.y) || WIN_H - 50 };
  setState('drag');
});
ipcMain.on('pet:drag-end', () => {
  pet.vy = 0;
  setState('fall');
});
ipcMain.on('pet:menu', () => {
  buildMenu().popup({ window: win });
});
ipcMain.on('pet:ready', () => push());

// ---------------------------------------------------------------- boot
app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  loadSettings();
  focus.warmUp();
  if (process.platform === 'win32') setInterval(checkSeen, SEEN_POLL_MS);

  const area = screen.getPrimaryDisplay().workArea;
  pet.x = clampX(area, area.x + area.width * 0.7);
  pet.y = groundY(area);

  win = new BrowserWindow({
    x: Math.round(pet.x),
    y: Math.round(pet.y),
    width: WIN_W,
    height: WIN_H,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.showInactive();
    push();
  });

  createTray();
  startServer();
  pickNext();
  setInterval(tick, TICK_MS);

  // Packaged app updated or moved: point the existing hook launcher at the current executable.
  if (app.isPackaged) {
    try { hooks.refreshLauncher({ runtime: hookRuntime(), notifySource: NOTIFY_SOURCE }); } catch (e) { console.error(e); }
  }
  setTimeout(() => firstRunSetup()
    .then(() => keepCodexTrusted())
    .catch((e) => console.error(e)), 1500);
});

app.on('second-instance', () => {
  if (win) {
    win.showInactive();
    send('pet:react', 'poke');
  }
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => focus.stop());
