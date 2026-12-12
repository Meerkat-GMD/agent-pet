#!/usr/bin/env node
'use strict';
/*
 * CLI for connecting Agent Pet to Claude Code, Codex and Antigravity.
 * (Users of the packaged app can do the same from the tray menu instead.)
 *
 *   node scripts/install-hooks.js                 install for every tool found
 *   node scripts/install-hooks.js --only codex    only some tools (comma separated)
 *   node scripts/install-hooks.js --dry-run       print the resulting config, change nothing
 *   node scripts/install-hooks.js --status        show what is connected
 *   node scripts/install-hooks.js --uninstall     remove everything Agent Pet added
 */
const path = require('path');
const installer = require('../src/hooks-installer');

const args = process.argv.slice(2);
const has = (f) => args.includes(f);
const onlyIdx = args.indexOf('--only');
const ids = onlyIdx >= 0
  ? String(args[onlyIdx + 1] || '').split(',').map((s) => s.trim()).filter((s) => installer.TOOL_IDS.includes(s))
  : installer.TOOL_IDS;
const dry = has('--dry-run');

function print(results) {
  for (const r of results) {
    const mark = r.skipped ? '-' : r.ok ? '✓' : '✗';
    console.log(`${mark} ${r.label}: ${r.message}`);
    if (r.ok && !r.skipped && r.note && !has('--uninstall')) console.log(`    ! ${r.note}`);
    if (dry && r.result) console.log(JSON.stringify(r.result, null, 2).replace(/^/gm, '      '));
  }
}

if (has('--status')) {
  for (const s of installer.status()) {
    const state = !s.detected ? '설치되지 않음' : s.installed ? '연결됨' : '연결 안 됨';
    console.log(`${s.label.padEnd(12)} ${state}${s.error ? ` (설정 파일 오류: ${s.error})` : ''}`);
  }
} else if (has('--uninstall')) {
  console.log(`Agent Pet 훅 제거${dry ? ' (dry run)' : ''}`);
  print(installer.uninstall({ ids, dry }));
} else {
  console.log(`Agent Pet 훅 설치${dry ? ' (dry run: 아무것도 변경하지 않음)' : ''}`);
  installer.connect({
    ids,
    dry,
    runtime: { exe: process.execPath, runAsNode: false },
    notifySource: path.join(__dirname, '..', 'hooks', 'notify.js'),
  }).then((results) => {
    print(results);
    if (!dry) console.log('완료. 이미 열려 있는 에이전트 세션은 다시 시작해야 새 훅이 적용됩니다.');
  });
}
