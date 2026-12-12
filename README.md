<p align="center"><img src="build/icon.png" width="128" alt="Agent Pet"></p>

<h1 align="center">Agent Pet 🐹</h1>

<p align="center">
화면을 돌아다니다가 <b>Claude Code · Codex · Antigravity</b>의 작업이 끝나거나 질문이 오면<br>
마우스 커서 쪽으로 달려와 <b>점프하면서</b> 알려 주는 데스크톱 펫입니다.<br>
Windows · macOS
</p>

<p align="center"><a href="README.en.md">English</a></p>

---

AI 에이전트에게 일을 맡겨 두고 다른 작업을 하다 보면, 작업이 끝났거나 승인을 기다리고 있다는 알림을 놓치기 쉽습니다. Agent Pet은 평소에는 화면 아래쪽을 조용히 걸어 다니다가, 에이전트가 사용자를 필요로 하는 순간 눈에 띄게 알려 줍니다.

- **작업 완료** → 머리 위에 `!`가 뜨고, 밝은 효과음이 납니다
- **질문 · 승인 요청** → 머리 위에 `?`가 뜨고, 띠링띠링 효과음이 납니다
- **오류 · 중단** → 빨간 말풍선이 뜹니다
- 머리 위 느낌표와 말풍선 색으로 어느 도구에서 온 알림인지 구분합니다: Claude(주황) · Codex(보라) · Antigravity(파랑)
- 말풍선에 프로젝트 폴더 이름과 마지막 메시지 요약이 표시됩니다
- 모니터가 여러 대라도, 알림이 오면 마우스 커서가 있는 화면으로 찾아옵니다

## 설치

### 1. 앱 설치

[Releases](../../releases) 페이지에서 운영체제에 맞는 파일을 내려받습니다.

| OS | 파일 |
|---|---|
| Windows | `AgentPet-Setup-x.y.z.exe` |
| macOS (Apple Silicon) | `AgentPet-x.y.z-arm64.dmg` |
| macOS (Intel) | `AgentPet-x.y.z-x64.dmg` |

> **macOS 사용자:** 이 앱은 Apple 개발자 인증서로 서명되어 있지 않습니다. 처음 실행할 때 "손상되었기 때문에 열 수 없습니다"라는 메시지가 나오면, 앱을 `응용 프로그램` 폴더로 옮긴 뒤 터미널에서 아래 명령을 한 번 실행해 주세요.
>
> ```bash
> xattr -cr "/Applications/Agent Pet.app"
> ```

> **Windows 사용자:** SmartScreen 경고가 나오면 `추가 정보` → `실행`을 눌러 주세요.

### 2. 에이전트 연결

앱을 처음 실행하면, 설치된 도구를 자동으로 찾아서 **"에이전트와 연결할까요?"** 라고 물어봅니다. `연결하기`를 누르면 설정이 끝납니다.

나중에 바꾸고 싶을 때는 **트레이 아이콘**(macOS는 메뉴 막대)이나 **캐릭터를 우클릭**해서 `에이전트 연결` 메뉴를 열면, 도구별로 연결하거나 해제할 수 있습니다.

Node.js는 따로 설치하지 않아도 됩니다. 훅은 Agent Pet 앱 자체를 실행해서 처리합니다.

### 3. 도구별 추가 설정

| 도구 | 해야 할 일 |
|---|---|
| **Claude Code** | 없음. 이미 열려 있는 세션은 다시 시작해야 적용됩니다. |
| **Codex** | 따로 할 일은 없습니다. Codex는 보안을 위해 새 훅을 **한 번 승인(trust)**해야 실행하는데, 연결할 때 Agent Pet이 Codex를 통해 **자신이 추가한 훅만** 승인해 둡니다. 자동 승인에 실패하면 안내가 뜹니다: 그때는 `codex`(PowerShell에서는 `codex.cmd`)를 실행하고 `/hooks`에서 `agent-pet` 항목을 직접 승인해 주세요. |
| **Antigravity** | 없음. 단, Antigravity에는 "승인 대기" 이벤트가 없어서 **작업 완료와 질문(`ask_question`)만** 알려 줍니다. 승인 대기 알림이 필요하면 Antigravity 자체 알림도 함께 켜 두세요. |

## 사용법

| 동작 | 결과 |
|---|---|
| 캐릭터나 말풍선 클릭 | 알림을 보낸 창(터미널, VS Code, Antigravity, Claude 앱 등)을 앞으로 가져오고 알림을 확인 처리합니다. Claude 앱과 Codex 앱은 알림을 보낸 **대화(세션)까지 열어 줍니다**. 남은 알림이 있으면 다음 알림을 보여 줍니다. |
| 알림을 보낸 창으로 직접 이동 | 그 창에서 키보드나 마우스를 쓰면 알림이 저절로 사라집니다 (Windows). Claude 앱과 Codex 앱처럼 대화가 여러 개인 앱은, 알림이 온 뒤에 그 창으로 전환해야 사라집니다. |
| 캐릭터 드래그 | 집어서 옮깁니다 (놓으면 바닥으로 떨어집니다) |
| 캐릭터 우클릭 / 트레이 아이콘 | 메뉴: 에이전트 연결, 테스트 알림, 소리, 커서로 달려오기, 로그인 시 자동 실행, 숨기기, 종료 |

캐릭터가 없는 빈 공간은 클릭이 그대로 뒤쪽 창으로 전달되므로, 작업을 방해하지 않습니다.

> **창 이동 방식:** Windows에서는 훅을 실행한 프로세스의 부모를 거슬러 올라가 창을 가진 프로그램을 찾습니다. macOS에서는 훅을 실행한 앱(Terminal, iTerm, VS Code 등)을 활성화하므로, 탭까지 고르지는 못합니다. Linux에서는 아직 창 이동을 지원하지 않습니다.
>
> **세션 이동:** Claude 데스크톱 앱은 `claude://code/continue?session=local_…`, Codex 데스크톱 앱은 `codex://threads/<대화 ID>` 링크로 해당 대화를 엽니다. 터미널의 탭이나 Antigravity의 대화까지 고르지는 못하고, 창만 앞으로 가져옵니다.

## 어떤 이벤트에 반응하나요?

| 도구 | 설정 파일 | 완료 | 질문 · 승인 | 오류 |
|---|---|---|---|---|
| Claude Code | `~/.claude/settings.json` | `Stop` | `Notification` (권한 요청, 입력 대기) | `StopFailure` |
| Codex | `~/.codex/hooks.json` | `Stop` | `PermissionRequest` | — |
| Antigravity | `~/.gemini/config/hooks.json` | `Stop` (백그라운드 작업까지 끝났을 때) | `PreToolUse: ask_question` | `Stop` (오류로 종료) |

- 기존에 설정해 둔 다른 훅은 **그대로 유지**됩니다.
- 처음 수정하기 전에 원본을 `*.agent-pet.bak`으로 백업합니다.
- 연결을 해제하면 Agent Pet이 추가한 항목만 정확히 제거됩니다.
- Codex의 `config.toml`에는 Agent Pet 훅의 승인 기록(`[hooks.state]`)만 추가합니다. 이 기록은 `codex app-server`를 통해 Codex가 직접 씁니다. `notify` 설정과 다른 훅의 승인 상태는 건드리지 않습니다.
- 앱을 시작할 때마다 Codex 훅의 승인 상태를 확인하고, `hooks.json`이 바뀌어 승인이 풀린 Agent Pet 훅을 다시 승인합니다.

## 동작 방식

```
Claude Code / Codex / Antigravity
        │  훅 실행 (stdin으로 JSON 전달)
        ▼
~/.agent-pet/notify.cmd|sh  →  notify.js  ──POST──▶  127.0.0.1:47321  ──▶  Agent Pet
```

- 알림 서버는 `127.0.0.1`에서만 열리고, `x-agent-pet` 헤더가 있는 요청만 받습니다. 그래서 웹 페이지가 가짜 알림을 보낼 수 없습니다.
- 앱이 꺼져 있으면 훅은 1~2초 안에 조용히 종료되므로, 에이전트 작업이 지연되지 않습니다.
- 앱이 업데이트되거나 다른 위치로 옮겨지면, 다음 실행 때 훅 실행 경로를 자동으로 갱신합니다.
- 포트를 바꾸려면 앱과 훅 양쪽에 `AGENT_PET_PORT` 환경 변수를 설정합니다.

## 문제 해결

- **알림이 안 와요**
  1. 트레이 메뉴 → `테스트 알림 보내기`로 캐릭터가 반응하는지 확인합니다.
  2. 트레이 메뉴 → `에이전트 연결`에서 해당 도구가 체크되어 있는지 확인합니다.
  3. 에이전트 세션을 다시 시작합니다. (Codex는 `/hooks`에서 `agent-pet` 항목이 승인되어 있는지 확인)
  4. 터미널에서 직접 보내 볼 수도 있습니다: `~/.agent-pet/notify.sh test` (Windows: `%USERPROFILE%\.agent-pet\notify.cmd test`)
- **설정 파일 오류로 표시돼요**: 해당 도구의 설정 파일이 올바른 JSON이 아닙니다. Agent Pet은 이 경우 파일을 수정하지 않습니다. 파일을 고친 뒤 다시 연결해 주세요.
- **완전히 제거하고 싶어요**: 트레이 메뉴 → `에이전트 연결` → `모두 연결 해제`를 누른 뒤 앱을 삭제합니다.

## 개발

Node.js 18 이상이 필요합니다.

```bash
npm install
npm start                 # 개발 모드로 실행
npm run install-hooks     # CLI로 훅 연결 (--dry-run, --only codex, --status 지원)
npm run uninstall-hooks   # 훅 연결 해제
npm run test-alert        # 테스트 알림 보내기
npm run icon              # build/icon.png 다시 생성
npm run dist:win          # Windows 설치 파일 빌드 (dist/)
npm run dist:mac          # macOS dmg 빌드 (macOS에서만)
```

`v`로 시작하는 태그를 푸시하면 GitHub Actions가 Windows · macOS 설치 파일을 빌드해서 Release에 올립니다.

```bash
git tag v0.1.0
git push origin v0.1.0
```

### 프로젝트 구조

```
src/main.js               창 · 이동 상태 머신 · 로컬 알림 서버 · 트레이 메뉴 · 첫 실행 안내
src/hooks-installer.js    도구별 훅 설치/제거 (앱과 CLI가 함께 사용)
src/codex-trust.js        codex app-server로 Agent Pet의 Codex 훅을 승인
src/preload.js            렌더러와 통신하는 IPC 브리지 (허용된 채널만)
src/renderer/             캐릭터 SVG · CSS 애니메이션 · 말풍선 · 효과음(WebAudio)
hooks/notify.js           각 도구의 훅 데이터를 알림으로 변환해서 앱에 전달
scripts/install-hooks.js  훅 설치 CLI
scripts/make-icon.js      앱 아이콘 생성
```

### 새 에이전트 도구를 추가하려면

1. `hooks/notify.js`에 `fromXxx(payload)` 함수를 추가해서, 훅 데이터를 `{ kind: 'done' | 'question' | 'error', title, message }`로 변환합니다.
2. `src/hooks-installer.js`의 `paths().tools`와 `TOOLS`에 설정 파일 위치와 설치/제거 로직을 추가합니다.
3. `src/main.js`의 `SOURCE_LABELS`와 `src/renderer/pet.js`의 `ACCENTS`에 이름과 색을 추가합니다.

Pull Request를 환영합니다!

## 라이선스

[MIT](LICENSE)
