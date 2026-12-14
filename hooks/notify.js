#!/usr/bin/env node
'use strict';
/*
 * Agent Pet hook bridge.
 *
 *   node notify.js <claude|codex|antigravity|test>
 *
 * Reads the hook payload from stdin (or a JSON argument, for Codex's legacy
 * `notify` setting), turns it into a small event and POSTs it to the pet app on
 * 127.0.0.1. It never blocks or changes what the agent does: it always exits 0
 * and only prints what the calling tool requires (Antigravity needs a decision).
 * If the pet app isn't running, it silently does nothing.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');

const HOST = '127.0.0.1';
const PORT = Number(process.env.AGENT_PET_PORT) || 47321;
const source = String(process.argv[2] || 'unknown').toLowerCase();
const argJson = process.argv.slice(3).find((a) => a.trim().startsWith('{'));

function readStdin(ms) {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    const done = () => { clearTimeout(timer); resolve(data); };
    const timer = setTimeout(done, ms);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; });
    process.stdin.on('end', done);
    process.stdin.on('error', done);
  });
}

const short = (s, n = 160) => {
  if (s == null) return '';
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

function projectOf(p) {
  const dir = p.cwd || (Array.isArray(p.workspacePaths) && p.workspacePaths[0]) || '';
  if (!dir) return '';
  const clean = String(dir).replace(/^file:\/\//, '').replace(/[\\/]+$/, '');
  return path.basename(clean.replace(/\\/g, '/'));
}

function textOfQuestions(q) {
  if (!q) return '';
  const list = Array.isArray(q) ? q : [q];
  return list
    .map((x) => (typeof x === 'string' ? x : x && (x.question || x.text || x.title || x.prompt)))
    .filter(Boolean)
    .join(' / ');
}

// ---------------------------------------------------------------- per-tool mapping
function fromClaude(p) {
  const ev = p.hook_event_name;
  if (ev === 'Stop') {
    if (p.stop_hook_active) return null;
    return { kind: 'done', title: '작업 완료!', message: short(p.last_assistant_message) };
  }
  if (ev === 'StopFailure') {
    return { kind: 'error', title: '작업이 중단됐어요', message: short(p.error || p.message) };
  }
  if (ev === 'Notification') {
    const t = p.notification_type;
    if (t === 'auth_success') return null;
    const titles = {
      permission_prompt: '권한 확인이 필요해요',
      idle_prompt: '입력을 기다리고 있어요',
      elicitation_dialog: '질문이 있어요',
    };
    return { kind: 'question', title: titles[t] || '확인이 필요해요', message: short(p.message) };
  }
  if (ev === 'PermissionRequest') {
    const cmd = p.tool_input && (p.tool_input.command || p.tool_input.file_path);
    return { kind: 'question', title: '권한 확인이 필요해요', message: short([p.tool_name, cmd].filter(Boolean).join(': ')) };
  }
  return null;
}

/**
 * The session_meta record Codex writes as the first line of a session's
 * transcript, or null when it can't be read. Only the first line is read: the
 * rest of the file can be large.
 */
function codexSessionMeta(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !transcriptPath) return null;
  let fd;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const chunk = Buffer.alloc(64 * 1024);
    const parts = [];
    for (let pos = 0, total = 0; total < 2 * 1024 * 1024;) {
      const n = fs.readSync(fd, chunk, 0, chunk.length, pos);
      if (n <= 0) break;
      const nl = chunk.subarray(0, n).indexOf(10);
      parts.push(Buffer.from(chunk.subarray(0, nl >= 0 ? nl : n)));
      if (nl >= 0) break;
      pos += n;
      total += n;
    }
    const first = JSON.parse(Buffer.concat(parts).toString('utf8'));
    return first && first.type === 'session_meta' && first.payload ? first.payload : null;
  } catch (_) {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) { /* ignore */ }
  }
}

/**
 * True for Codex sessions the user didn't start themselves: sub-agents that a
 * session spawned, and non-interactive `codex exec` runs (scripts and agents use
 * these to farm out work, e.g. one run per generated image). Their "done" would
 * otherwise arrive once per worker. Unknown -> false, so alerts are never lost.
 */
function isCodexWorker(p) {
  if (p.agent_id || p.agent_type) return true;
  const meta = codexSessionMeta(p.transcript_path);
  if (!meta) return false;
  if (meta.thread_source === 'subagent') return true;
  if (meta.source && typeof meta.source === 'object' && meta.source.subagent) return true;
  return meta.originator === 'codex_exec';
}

function fromCodex(p) {
  // Legacy `notify = [...]` payload (hyphenated keys)
  if (p.type === 'agent-turn-complete') {
    return { kind: 'done', title: '작업 완료!', message: short(p['last-assistant-message']) };
  }
  if (p.type === 'approval-requested') {
    return { kind: 'question', title: '승인이 필요해요', message: '' };
  }
  const ev = p.hook_event_name;
  if (ev === 'Stop') {
    if (p.stop_hook_active) return null;
    // Approval requests still come through: a worker waiting on one is stuck until the user answers.
    if (isCodexWorker(p)) return null;
    return { kind: 'done', title: '작업 완료!', message: short(p.last_assistant_message) };
  }
  if (ev === 'PermissionRequest') {
    const ti = p.tool_input || {};
    const what = ti.description || ti.command || '';
    return { kind: 'question', title: '승인이 필요해요', message: short([p.tool_name, what].filter(Boolean).join(': ')) };
  }
  return null;
}

function fromAntigravity(p) {
  const ev = p.hookEventName || p.hook_event_name;
  if (ev === 'Stop') {
    if (p.fullyIdle === false) return null; // background work still running; another Stop will follow
    const reason = p.terminationReason;
    if (reason === 'USER_CANCELED') return null;
    if (reason === 'ERROR' || /^MAX_/.test(reason || '')) {
      return { kind: 'error', title: '작업이 중단됐어요', message: short(p.error || reason) };
    }
    return { kind: 'done', title: '작업 완료!', message: p.lastUserInput ? short(`요청: ${p.lastUserInput}`) : '' };
  }
  if (ev === 'PreToolUse') {
    const call = p.toolCall || {};
    if (call.name !== 'ask_question') return null;
    const args = call.args || {};
    return { kind: 'question', title: '질문이 있어요', message: short(textOfQuestions(args.questions || args.question)) };
  }
  return null;
}

function antigravityReply(p) {
  const ev = p.hookEventName || p.hook_event_name;
  if (ev === 'Stop') return { decision: 'stop' }; // anything but "continue" lets the agent stop
  if (ev === 'PreToolUse') return { decision: 'allow' };
  return {};
}

// ---------------------------------------------------------------- send
function post(event) {
  return new Promise((resolve) => {
    const body = Buffer.from(JSON.stringify(event));
    const req = http.request(
      {
        host: HOST,
        port: PORT,
        path: '/notify',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'content-length': body.length, 'x-agent-pet': '1' },
        timeout: 4000,
      },
      (res) => { res.resume(); res.on('end', resolve); },
    );
    req.on('timeout', () => req.destroy());
    req.on('error', resolve);
    req.end(body);
  });
}

async function main() {
  let payload = {};
  const raw = argJson || (source === 'test' ? '' : await readStdin(2000));
  try { payload = raw ? JSON.parse(raw) : {}; } catch (_) { payload = {}; }

  let event = null;
  if (source === 'claude') event = fromClaude(payload);
  else if (source === 'codex') event = fromCodex(payload);
  else if (source === 'antigravity') event = fromAntigravity(payload);
  else if (source === 'test') event = { kind: 'done', title: '테스트 알림이에요!', message: '알림이 잘 도착했어요. 캐릭터를 클릭하면 사라져요.' };

  if (event) {
    event.source = source;
    event.project = projectOf(payload);
    // Lets the app find the window this agent runs in, so clicking the alert can bring it up.
    event.pid = process.pid;
    if (process.env.WT_SESSION) event.wt = true;
    if (process.env.__CFBundleIdentifier) event.bundleId = process.env.__CFBundleIdentifier;
    // Which conversation it was, so a click can open that session and not just the app.
    if (typeof payload.session_id === 'string') event.sessionId = payload.session_id.slice(0, 100);
    if (source === 'claude' && process.env.CLAUDE_CODE_HOST_SESSION_ID) {
      event.hostSession = String(process.env.CLAUDE_CODE_HOST_SESSION_ID).slice(0, 100); // Claude desktop app
    }
    await post(event);
  }

  if (source === 'antigravity') process.stdout.write(JSON.stringify(antigravityReply(payload)));
}

main()
  .catch(() => {})
  .finally(() => process.exit(0));
