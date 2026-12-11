'use strict';
/*
 * Bring the agent's window to the front when its alert is clicked.
 *
 * When a hook reports in, its process is still alive (it waits for our reply),
 * so we can find the window it belongs to:
 *   - Windows: walk up the hook's parent processes until one owns a visible
 *     top-level window (Windows Terminal, VS Code, Antigravity, Claude, ...).
 *     A small PowerShell helper with a few user32 calls does the lookup and the
 *     focusing; it is started once and kept running so each call is fast.
 *   - macOS: the hook inherits __CFBundleIdentifier from the app that launched
 *     it (Terminal, iTerm, VS Code, ...); otherwise walk `ps` up to a .app bundle.
 *     Activating is `open -b <id>` / `open -a <app>`.
 *   - Linux: not supported yet (clicking just dismisses the alert).
 */
const { spawn, execFile } = require('child_process');

const CS = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class AgentPetFocus {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PROCESSENTRY32 {
    public uint dwSize; public uint cntUsage; public uint th32ProcessID; public IntPtr th32DefaultHeapID;
    public uint th32ModuleID; public uint cntThreads; public uint th32ParentProcessID; public int pcPriClassBase;
    public uint dwFlags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szExeFile;
  }
  [DllImport("kernel32.dll")] static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32FirstW(IntPtr h, ref PROCESSENTRY32 e);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool Process32NextW(IntPtr h, ref PROCESSENTRY32 e);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowTextLengthW(IntPtr h);
  [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

  // First real app window (visible, titled, not owned, not a tool window) of every process.
  static Dictionary<uint, IntPtr> AppWindows() {
    var map = new Dictionary<uint, IntPtr>();
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || GetWindowTextLengthW(h) == 0) return true;
      if (GetWindow(h, 4) != IntPtr.Zero) return true;
      if ((GetWindowLongW(h, -20) & 0x80) != 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!map.ContainsKey(pid)) map[pid] = h;
      return true;
    }, IntPtr.Zero);
    return map;
  }

  static void Processes(Dictionary<uint, uint> parent, Dictionary<uint, string> name) {
    IntPtr snap = CreateToolhelp32Snapshot(2, 0);
    var e = new PROCESSENTRY32(); e.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32));
    if (Process32FirstW(snap, ref e)) {
      do { parent[e.th32ProcessID] = e.th32ParentProcessID; name[e.th32ProcessID] = e.szExeFile.ToLowerInvariant(); }
      while (Process32NextW(snap, ref e));
    }
    CloseHandle(snap);
  }

  static readonly string[] Stop = { "explorer.exe", "svchost.exe", "services.exe", "wininit.exe", "winlogon.exe", "sihost.exe", "userinit.exe" };

  // "<pid> <hwnd> <exe>" of the nearest ancestor of pid that owns a window, or "none".
  public static string Locate(uint pid) {
    var parent = new Dictionary<uint, uint>(); var name = new Dictionary<uint, string>();
    Processes(parent, name);
    var wins = AppWindows();
    uint cur = pid;
    for (int i = 0; i < 32 && cur != 0; i++) {
      string n; if (!name.TryGetValue(cur, out n)) break;
      if (Array.IndexOf(Stop, n) >= 0) break;
      IntPtr h;
      if (wins.TryGetValue(cur, out h)) return cur + " " + h.ToInt64() + " " + n;
      // classic console: the window belongs to the conhost.exe child of the shell
      foreach (var kv in parent) {
        string cn;
        if (kv.Value == cur && name.TryGetValue(kv.Key, out cn) && (cn == "conhost.exe" || cn == "openconsole.exe") && wins.TryGetValue(kv.Key, out h))
          return kv.Key + " " + h.ToInt64() + " " + cn;
      }
      uint p; if (!parent.TryGetValue(cur, out p) || p == cur) break;
      cur = p;
    }
    return "none";
  }

  // Window of the first running process with this exe name (e.g. windowsterminal.exe).
  public static string ByName(string exe) {
    var parent = new Dictionary<uint, uint>(); var name = new Dictionary<uint, string>();
    Processes(parent, name);
    var wins = AppWindows();
    foreach (var kv in wins) {
      string n; if (name.TryGetValue(kv.Key, out n) && n == exe) return kv.Key + " " + kv.Value.ToInt64() + " " + n;
    }
    return "none";
  }

  public static string Focus(long hwnd, uint pid) {
    IntPtr h = new IntPtr(hwnd);
    if (!IsWindow(h)) { if (!AppWindows().TryGetValue(pid, out h)) return "gone"; }
    if (IsIconic(h)) ShowWindow(h, 9);
    uint ignored;
    uint fgThread = GetWindowThreadProcessId(GetForegroundWindow(), out ignored);
    uint me = GetCurrentThreadId();
    bool attached = fgThread != 0 && fgThread != me && AttachThreadInput(me, fgThread, true);
    BringWindowToTop(h);
    SetForegroundWindow(h);
    if (attached) AttachThreadInput(me, fgThread, false);
    if (GetForegroundWindow() != h) {
      // Windows only lets the app that got the last input steal focus; a synthetic Alt tap counts.
      keybd_event(0x12, 0, 0, UIntPtr.Zero); keybd_event(0x12, 0, 2, UIntPtr.Zero);
      SetForegroundWindow(h);
    }
    return GetForegroundWindow() == h ? "ok" : "fail";
  }
}
`;

const PS = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${CS}
'@
[Console]::Out.WriteLine('ready')
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $p = $line.Split(' ')
  try {
    switch ($p[0]) {
      'locate' { $r = [AgentPetFocus]::Locate([uint32]$p[1]) }
      'byname' { $r = [AgentPetFocus]::ByName($p[1]) }
      'focus'  { $r = [AgentPetFocus]::Focus([int64]$p[1], [uint32]$p[2]) }
      default  { $r = 'unknown' }
    }
  } catch { $r = 'error' }
  [Console]::Out.WriteLine([string]$r)
}
`;

// ---------------------------------------------------------------- Windows helper process
let helper = null;

function startHelper() {
  if (helper) return helper;
  const proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  const h = { proc, queue: [], buf: '', ready: null };
  h.ready = new Promise((resolve) => { h.onReady = resolve; });
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    h.buf += chunk;
    let i;
    while ((i = h.buf.indexOf('\n')) >= 0) {
      const line = h.buf.slice(0, i).trim();
      h.buf = h.buf.slice(i + 1);
      if (line === 'ready' && h.onReady) { h.onReady(true); h.onReady = null; continue; }
      const next = h.queue.shift();
      if (next) next(line);
    }
  });
  const fail = () => {
    if (h.onReady) h.onReady(false);
    for (const r of h.queue.splice(0)) r('error');
    if (helper === h) helper = null;
  };
  proc.on('exit', fail);
  proc.on('error', fail);
  helper = h;
  return h;
}

function ask(cmd, timeoutMs) {
  const h = startHelper();
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    setTimeout(() => finish('timeout'), timeoutMs);
    h.ready.then((ok) => {
      if (!ok || done) return finish('error');
      h.queue.push(finish);
      h.proc.stdin.write(`${cmd}\n`);
    });
  });
}

function parseWin(line) {
  const m = /^(\d+) (-?\d+) (\S+)$/.exec(line || '');
  return m ? { pid: Number(m[1]), hwnd: m[2], exe: m[3] } : null;
}

// ---------------------------------------------------------------- macOS
function run(cmd, args, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, encoding: 'utf8' }, (err, out) => resolve(err ? null : out));
  });
}

async function macLocate(info) {
  if (info.bundleId) return { bundleId: info.bundleId };
  const out = await run('ps', ['-axo', 'pid=,ppid=,comm='], 1500);
  if (!out) return null;
  const parent = new Map();
  const comm = new Map();
  for (const l of out.split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l);
    if (m) { parent.set(Number(m[1]), Number(m[2])); comm.set(Number(m[1]), m[3]); }
  }
  let cur = info.pid;
  for (let i = 0; i < 32 && cur > 1; i++) {
    const m = /^(.*?\.app)\/Contents\/MacOS\//.exec(comm.get(cur) || '');
    if (m) return { appPath: m[1] };
    cur = parent.get(cur);
  }
  return null;
}

// ---------------------------------------------------------------- public API
/** Called while the hook is still waiting for our reply. Resolves to a target or null. */
async function locate(info) {
  const pid = Number(info && info.pid);
  try {
    if (process.platform === 'win32') {
      let t = Number.isInteger(pid) && pid > 0 ? parseWin(await ask(`locate ${pid}`, 2500)) : null;
      // A console handed off to Windows Terminal is not under the terminal's process tree.
      if (!t && info.wt) t = parseWin(await ask('byname windowsterminal.exe', 2500));
      return t;
    }
    if (process.platform === 'darwin') {
      const bundleId = typeof info.bundleId === 'string' && /^[\w.-]{1,200}$/.test(info.bundleId) ? info.bundleId : '';
      return await macLocate({ pid, bundleId });
    }
  } catch (_) { /* best effort */ }
  return null;
}

/** Bring the target's window to the front. Resolves to true when it worked. */
async function activate(target) {
  if (!target) return false;
  try {
    if (process.platform === 'win32') {
      if (!/^-?\d+$/.test(String(target.hwnd))) return false;
      return (await ask(`focus ${target.hwnd} ${Number(target.pid) || 0}`, 2500)) === 'ok';
    }
    if (process.platform === 'darwin') {
      if (target.bundleId) return (await run('open', ['-b', target.bundleId], 3000)) !== null;
      if (target.appPath) return (await run('open', ['-a', target.appPath], 3000)) !== null;
    }
  } catch (_) { /* best effort */ }
  return false;
}

/** Start the Windows helper early so the first alert does not pay its start-up time. */
function warmUp() {
  if (process.platform === 'win32') startHelper();
}

function stop() {
  if (helper) { try { helper.proc.kill(); } catch (_) { /* gone */ } helper = null; }
}

module.exports = { locate, activate, warmUp, stop, supported: process.platform === 'win32' || process.platform === 'darwin' };
