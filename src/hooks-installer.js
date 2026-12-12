'use strict';
/*
 * Installs / removes Agent Pet hooks for Claude Code, Codex and Antigravity.
 * Used by both the app (tray menu, first-run prompt) and the CLI
 * (scripts/install-hooks.js).
 *
 * Layout written to the user's home:
 *   ~/.agent-pet/notify.js            hook bridge (copied from hooks/notify.js)
 *   ~/.agent-pet/notify.cmd|notify.sh launcher with the absolute runtime path
 *
 * The runtime is either a real `node`, or the Agent Pet executable itself
 * started with ELECTRON_RUN_AS_NODE=1, so users of the packaged app don't need
 * Node.js installed.
 *
 * Existing hooks in each config file are kept. Before the first modification a
 * backup is written next to the file (*.agent-pet.bak). Our entries are
 * recognised by the "/.agent-pet/" path in their command.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { trustCodexHooks } = require('./codex-trust');

const IS_WIN = process.platform === 'win32';
const MARK = '/.agent-pet/';
const slash = (p) => p.replace(/\\/g, '/');

function paths(home = os.homedir()) {
  const codexDir = process.env.CODEX_HOME || path.join(home, '.codex');
  return {
    home,
    petDir: path.join(home, '.agent-pet'),
    launcher: path.join(home, '.agent-pet', IS_WIN ? 'notify.cmd' : 'notify.sh'),
    tools: {
      claude: { label: 'Claude Code', dir: path.join(home, '.claude'), file: path.join(home, '.claude', 'settings.json') },
      codex: { label: 'Codex', dir: codexDir, file: path.join(codexDir, 'hooks.json') },
      antigravity: { label: 'Antigravity', dir: path.join(home, '.gemini'), file: path.join(home, '.gemini', 'config', 'hooks.json') },
    },
  };
}

const TOOL_IDS = ['claude', 'codex', 'antigravity'];

// ---------------------------------------------------------------- JSON helpers
function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  if (!text.trim()) return fallback;
  return JSON.parse(text); // throws on invalid JSON -> caller reports, nothing is written
}

/** backup: only snapshot files that don't contain our entries yet (the user's original). */
function writeJson(file, data, dry, backup = true) {
  if (dry) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const bak = `${file}.agent-pet.bak`;
  if (backup && fs.existsSync(file) && !fs.existsSync(bak)) fs.copyFileSync(file, bak);
  const tmp = `${file}.agent-pet.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

const isOurs = (h) => !!(h && typeof h.command === 'string' && slash(h.command).toLowerCase().includes(MARK));

/** Remove our handlers from a { Event: [ {matcher?, hooks:[...]} ] } map. */
function stripGrouped(map) {
  for (const ev of Object.keys(map)) {
    if (!Array.isArray(map[ev])) continue;
    map[ev] = map[ev]
      .map((g) => (g && Array.isArray(g.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) } : g))
      .filter((g) => !(g && Array.isArray(g.hooks) && g.hooks.length === 0));
    if (map[ev].length === 0) delete map[ev];
  }
  return map;
}

function hasGrouped(map) {
  return Object.values(map || {}).some((groups) => Array.isArray(groups)
    && groups.some((g) => g && Array.isArray(g.hooks) && g.hooks.some(isOurs)));
}

// ---------------------------------------------------------------- launcher
/** Windows: 8.3 short path for a folder, so commands never need quotes. */
function shortPath(p) {
  if (!IS_WIN || !/\s/.test(p)) return p;
  try {
    const out = execFileSync('cmd.exe', [`/d /s /c "for %I in ("${p}") do @echo %~sI"`], {
      encoding: 'utf8', windowsHide: true, windowsVerbatimArguments: true,
    }).trim();
    return out && !/\s/.test(out) ? out : p;
  } catch (_) {
    return p;
  }
}

function hookCommand(source, home) {
  // Shorten only the home part so the "/.agent-pet/" marker stays readable.
  const P = paths(home);
  const launcher = `${slash(shortPath(P.home))}/.agent-pet/${path.basename(P.launcher)}`;
  return /\s/.test(launcher) ? `"${launcher}" ${source}` : `${launcher} ${source}`;
}

/**
 * runtime: { exe: absolute path, runAsNode: boolean }
 * notifySource: absolute path of hooks/notify.js (may be inside an asar archive)
 */
function writeLauncher({ runtime, notifySource, home, dry }) {
  const P = paths(home);
  if (dry) return;
  fs.mkdirSync(P.petDir, { recursive: true });
  fs.writeFileSync(path.join(P.petDir, 'notify.js'), fs.readFileSync(notifySource)); // read+write works from asar too
  const exe = runtime.exe;
  const content = IS_WIN
    ? ['@echo off', runtime.runAsNode ? 'set ELECTRON_RUN_AS_NODE=1' : null, `"${exe}" "%~dp0notify.js" %*`, '']
      .filter((l) => l !== null).join('\r\n')
    : ['#!/bin/sh', runtime.runAsNode ? 'export ELECTRON_RUN_AS_NODE=1' : null, `exec "${exe}" "$(dirname "$0")/notify.js" "$@"`, '']
      .filter((l) => l !== null).join('\n');
  fs.writeFileSync(P.launcher, content);
  if (!IS_WIN) fs.chmodSync(P.launcher, 0o755);
}

// ---------------------------------------------------------------- per tool
const TOOLS = {
  claude: {
    installed(file) {
      return hasGrouped((readJson(file, {}) || {}).hooks);
    },
    apply(file, cmd, add, dry) {
      const settings = readJson(file, {});
      const pristine = !hasGrouped(settings.hooks);
      settings.hooks = stripGrouped(settings.hooks || {});
      if (add) {
        const handler = { type: 'command', command: cmd, timeout: 10 };
        (settings.hooks.Stop = settings.hooks.Stop || []).push({ hooks: [handler] });
        (settings.hooks.StopFailure = settings.hooks.StopFailure || []).push({ hooks: [handler] });
        (settings.hooks.Notification = settings.hooks.Notification || []).push({ matcher: '', hooks: [handler] });
      }
      if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
      writeJson(file, settings, dry, pristine);
      return settings;
    },
    events: 'Stop, StopFailure, Notification',
  },
  codex: {
    installed(file) {
      return hasGrouped((readJson(file, {}) || {}).hooks);
    },
    apply(file, cmd, add, dry) {
      const data = readJson(file, {});
      const pristine = !hasGrouped(data.hooks);
      data.hooks = stripGrouped(data.hooks || {});
      if (add) {
        const handler = { type: 'command', command: cmd, timeout: 10 };
        (data.hooks.Stop = data.hooks.Stop || []).push({ hooks: [handler] });
        (data.hooks.PermissionRequest = data.hooks.PermissionRequest || []).push({ matcher: '*', hooks: [handler] });
      }
      if (Object.keys(data.hooks).length === 0 && Object.keys(data).length === 1) {
        // nothing left but an empty "hooks": same as no file at all
        if (!dry && fs.existsSync(file)) fs.unlinkSync(file);
      } else {
        writeJson(file, data, dry, pristine);
      }
      return data;
    },
    events: 'Stop, PermissionRequest',
  },
  antigravity: {
    installed(file) {
      const data = readJson(file, {}) || {};
      return !!data['agent-pet'];
    },
    apply(file, cmd, add, dry) {
      const data = readJson(file, {});
      const pristine = !data['agent-pet'];
      delete data['agent-pet'];
      if (add) {
        const handler = { type: 'command', command: cmd, timeout: 10 };
        data['agent-pet'] = {
          enabled: true,
          Stop: [handler],
          PreToolUse: [{ matcher: 'ask_question', hooks: [handler] }],
        };
      }
      writeJson(file, data, dry, pristine);
      return data;
    },
    events: 'Stop, PreToolUse(ask_question)',
    note: 'Antigravity에는 "승인 대기" 훅이 없어서, 작업 완료와 질문(ask_question)만 알려 줍니다.',
  },
};

// ---------------------------------------------------------------- public API
function status(home) {
  const P = paths(home);
  return TOOL_IDS.map((id) => {
    const t = P.tools[id];
    let installed = false;
    let error = null;
    try { installed = TOOLS[id].installed(t.file); } catch (e) { error = e.message; }
    return { id, label: t.label, detected: fs.existsSync(t.dir), installed, file: t.file, error };
  });
}

/**
 * install({ ids, runtime, notifySource, home, dry }) -> [{ id, label, ok, message, note }]
 * Tools whose config folder doesn't exist are skipped.
 */
function install({ ids = TOOL_IDS, runtime, notifySource, home, dry = false }) {
  const P = paths(home);
  writeLauncher({ runtime, notifySource, home, dry });
  return ids.map((id) => {
    const t = P.tools[id];
    if (!fs.existsSync(t.dir)) return { id, label: t.label, ok: false, skipped: true, message: `${slash(t.dir)} 없음 (설치되지 않은 도구)` };
    try {
      const result = TOOLS[id].apply(t.file, hookCommand(id, home), true, dry);
      return { id, label: t.label, ok: true, message: `${TOOLS[id].events} -> ${slash(t.file)}`, note: TOOLS[id].note, result };
    } catch (e) {
      return { id, label: t.label, ok: false, message: `실패: ${e.message} (이 도구의 설정은 변경하지 않았습니다)` };
    }
  });
}

/** uninstall({ ids, home, dry }) -> results. Removes ~/.agent-pet once nothing uses it. */
function uninstall({ ids = TOOL_IDS, home, dry = false } = {}) {
  const P = paths(home);
  const results = ids.map((id) => {
    const t = P.tools[id];
    if (!fs.existsSync(t.file)) return { id, label: t.label, ok: true, skipped: true, message: '설정 파일 없음' };
    try {
      if (!TOOLS[id].installed(t.file)) return { id, label: t.label, ok: true, skipped: true, message: '연결되어 있지 않음' };
      const result = TOOLS[id].apply(t.file, '', false, dry);
      return { id, label: t.label, ok: true, message: `제거됨 <- ${slash(t.file)}`, result };
    } catch (e) {
      return { id, label: t.label, ok: false, message: `실패: ${e.message}` };
    }
  });
  if (!dry && !status(home).some((s) => s.installed) && fs.existsSync(P.petDir)) {
    fs.rmSync(P.petDir, { recursive: true, force: true });
  }
  return results;
}

const CODEX_MANUAL = 'codex를 실행하고 /hooks에서 agent-pet 항목을 신뢰(trust)해 주세요. (Windows PowerShell에서는 codex.cmd로 실행하세요.)';

/**
 * Codex runs a new hook only after it has been trusted once. Trust our own
 * Codex hooks through Codex itself (see codex-trust.js).
 * -> { ok, trusted, already, message, note? }
 */
async function trustCodex({ home } = {}) {
  const t = await trustCodexHooks({ hooksFile: paths(home).tools.codex.file, home });
  if (!t.ok) t.note = `Codex 훅을 자동으로 승인하지 못했습니다 (${t.message}). ${CODEX_MANUAL}`;
  return t;
}

/** install() followed by Codex hook approval. Same arguments and results as install(). */
async function connect(opts) {
  const results = install(opts);
  const codex = results.find((r) => r.id === 'codex' && r.ok && !r.skipped);
  if (codex && !opts.dry) {
    const t = await trustCodex({ home: opts.home });
    codex.trust = t;
    if (t.ok) codex.message += ` (Codex 승인: ${t.message})`;
    else codex.note = t.note;
  }
  return results;
}

/** Keep ~/.agent-pet up to date when the app is updated or moved. */
function refreshLauncher({ runtime, notifySource, home }) {
  const P = paths(home);
  if (!fs.existsSync(P.launcher)) return false;
  writeLauncher({ runtime, notifySource, home });
  return true;
}

module.exports = { TOOL_IDS, paths, status, install, connect, trustCodex, uninstall, refreshLauncher, hookCommand };
