#!/usr/bin/env node
// 自动化测试套件 (v2.1.1)：全面覆盖 palettes / config / JSONC settings 保护 / theme 版本隔离备份与原子写 /
// ensure & uninstall 生命周期 / statusbar 多行渲染与指标口径 / git 特殊分支 / TaskCreate-Update / Unicode 安全清洗
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const pluginRoot = path.join(root, 'plugin');

const { PRESETS, PRESET_NAMES, resolvePreset } = require(path.join(pluginRoot, 'lib', 'palettes.cjs'));
const {
  buildParts,
  scanTranscript,
  stateFromPayload,
  parseGitBranchLine,
  sanitizeText,
  stripAnsi,
  visibleWidth,
  truncateToWidth,
  rgbTo256,
  use256Color,
  colorEnabled,
  activeThemeMode,
} = require(path.join(pluginRoot, 'lib', 'statusbar.cjs'));
const { inspect, applyTheme, revertTheme, buildTheme, backupPath } = await import(path.join(pluginRoot, 'lib', 'theme.mjs'));
const {
  readConfig,
  writeConfig,
  normalizeConfig,
  DEFAULT_CONFIG,
} = await import(path.join(pluginRoot, 'lib', 'config.mjs'));
const {
  readSettings,
  updateSettings,
  isOwnStatusLine,
  settingsPath,
} = await import(path.join(pluginRoot, 'lib', 'locate.mjs'));

const tmpDirs = [];
function mkTmp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}

// 保证无论正常还是异常退出都能清理所有临时目录
process.on('exit', () => {
  for (const d of tmpDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    process.stdout.write(`  ✓ ${name}\n`);
  } catch (err) {
    process.stderr.write(`  ✗ ${name}\n    ${err.stack || err.message}\n`);
    process.exitCode = 1;
  }
}

const dummyColors = '{brand:"#28B894",logo:{edge:"#28B894"}}';
const fakeBundle = [
  'var a={name:"dark",colors:' + dummyColors + '},',
  'b={name:"dark-ansi",colors:' + dummyColors + '},',
  'c={name:"dark-colorblind",colors:' + dummyColors + '},',
  'd={name:"light",colors:' + dummyColors + '},',
  'e={name:"light-ansi",colors:' + dummyColors + '},',
  'f={name:"light-colorblind",colors:' + dummyColors + '};',
].join('');

function makeFakePkg(version = '2.192.0') {
  const dir = mkTmp(`cb-beautify-pkg-${version}-`);
  fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@tencent-ai/codebuddy-code', version }));
  fs.writeFileSync(path.join(dir, 'dist', 'codebuddy.js'), fakeBundle);
  return { root: dir, dist: path.join(dir, 'dist', 'codebuddy.js') };
}

process.stdout.write('Running codebuddy-cli-beautify v2.1.1 test suite...\n');

const prevCfgDir = process.env.CODEBUDDY_CONFIG_DIR;
const tmpCfgDir = mkTmp('cb-beautify-test-cfg-');
process.env.CODEBUDDY_CONFIG_DIR = tmpCfgDir;

try {
  // 1. Palettes
  test('palettes: all 4 presets have complete dark/light/colorblind/hud/powerline/logo', () => {
    assert.deepEqual(PRESET_NAMES, ['obsidian', 'qingci', 'warm', 'night-blue']);
    for (const name of PRESET_NAMES) {
      const p = resolvePreset(name);
      assert.equal(p.name, name);
      for (const mode of ['dark', 'darkColorblind', 'light', 'lightColorblind']) {
        const built = buildTheme(p[mode], mode.startsWith('light') ? 'light' : 'dark');
        assert.equal(built.logo.edge.toLowerCase(), p[mode].logo.toLowerCase());
      }
      assert.ok(p.hud.dark.model && p.hud.light.model);
      assert.ok(p.powerline.dark.bg.accent && p.powerline.light.bg.accent);
    }
    assert.equal(resolvePreset('unknown-name').name, 'obsidian');
  });

  // 2. Config read/write/normalize
  test('config: normalizeConfig & writeConfig/readConfig persist atomically', () => {
    const c = normalizeConfig({ preset: 'qingci', layout: 'powerline', style: 'nerd', showTodos: false, enabled: false });
    assert.equal(c.preset, 'qingci');
    assert.equal(c.layout, 'powerline');
    assert.equal(c.style, 'nerd');
    assert.equal(c.showTodos, false);
    assert.equal(c.enabled, false);
    assert.equal(c.showActivity, true);

    const fallback = normalizeConfig({ preset: 'bad', layout: 'bad', style: 'bad' });
    assert.deepEqual(fallback, DEFAULT_CONFIG);

    const saved = writeConfig({ preset: 'warm', layout: 'compact', showCost: false });
    assert.deepEqual(readConfig(), saved);
  });

  // 3. P0 #1: JSONC settings parsing & corrupted file protection
  test('P0 #1 locate: JSONC settings parsed cleanly; corrupted settings.json throws & never overwrites', () => {
    const sf = settingsPath();
    fs.writeFileSync(sf, `{
      // line comment
      "theme": "light",
      /* block comment */
      "endpoint": "proto://host//path",
      "model": "kimi-k3.2-flash",
    }\n`);
    const parsed = readSettings();
    assert.equal(parsed.theme, 'light');
    assert.equal(parsed.endpoint, 'proto://host//path');
    assert.equal(parsed.model, 'kimi-k3.2-flash');

    // Corrupted JSON must throw instead of returning {} and wiping user config
    const corrupted = '{ "theme": "light", broken json ';
    fs.writeFileSync(sf, corrupted);
    assert.throws(() => readSettings(), /解析/);
    assert.throws(() => updateSettings((s) => ({ ...s, foo: 1 })), /解析/);
    // Original file content untouched
    assert.equal(fs.readFileSync(sf, 'utf8'), corrupted);
    fs.rmSync(sf, { force: true });
    assert.deepEqual(readSettings(), {}); // ENOENT returns {}
  });

  // 4. P0 #3 & P2 #14: Version-isolated backups, single-pass patching, regex key-order independence, atomic revert
  test('P0 #3 & P2 #14 theme: version-isolated backup, preset switching, key-order agnostic inspect & clean revert', () => {
    const pkg1 = makeFakePkg('2.192.0');
    const before = inspect(pkg1.dist);
    assert.equal(before.ok, true);
    assert.equal(before.patched, false);
    assert.equal(before.version, '2.192.0');

    for (const preset of PRESET_NAMES) {
      const r = applyTheme(pkg1.dist, { preset });
      assert.equal(r.changed, true);
      assert.equal(r.preset, preset);
      const after = inspect(pkg1.dist, preset);
      assert.equal(after.ok, true);
      assert.equal(after.patched, true);
      assert.equal(after.preset, preset);
      assert.equal(after.patchedCount, 6);
    }

    // Verify backup is isolated under CODEBUDDY_CONFIG_DIR/beautify-backups/2.192.0-*
    const bp1 = backupPath(pkg1.dist);
    assert.ok(bp1.includes('beautify-backups') && bp1.includes('2.192.0'), `unexpected backup path: ${bp1}`);
    assert.ok(fs.existsSync(bp1));

    // Simulate CodeBuddy upgrade to 2.193.0 at the same path: old 2.192.0 backup must NOT be treated as valid backup!
    fs.writeFileSync(path.join(pkg1.root, 'package.json'), JSON.stringify({ name: '@tencent-ai/codebuddy-code', version: '2.193.0' }));
    fs.writeFileSync(pkg1.dist, fakeBundle);
    const afterUpgrade = inspect(pkg1.dist);
    assert.equal(afterUpgrade.version, '2.193.0');
    assert.equal(afterUpgrade.hasBackup, false, 'stale 2.192.0 backup must not match 2.193.0');

    // Apply & revert with removeBackup: true
    applyTheme(pkg1.dist, { preset: 'qingci' });
    const rev = revertTheme(pkg1.dist, { removeBackup: true });
    assert.equal(rev.changed, true);
    assert.equal(fs.readFileSync(pkg1.dist, 'utf8'), fakeBundle);
    assert.equal(fs.existsSync(backupPath(pkg1.dist)), false);

    // Key-order agnostic logo.edge detection (body before edge)
    const reordered = fakeBundle.replace(
      'var a={name:"dark",colors:{brand:"#28B894",logo:{edge:"#28B894"}}}',
      'var a={name:"dark",colors:{brand:"#4eb8c9",logo:{body:"#4eb8c9",edge:"#4eb8c9"}}}',
    );
    const tmpReord = path.join(pkg1.root, 'reord.js');
    fs.writeFileSync(tmpReord, reordered);
    const ri = inspect(tmpReord);
    assert.equal(ri.slotPresets.dark, 'qingci');
  });

  // 5. P0 #2 & P1 #4 & P2 #18: install -> ensure (no hijack / JSON notify) -> uninstall -> ensure (stays disabled!)
  test('P0 #2 & P1 #4 & P2 #18 lifecycle: install/ensure/uninstall respects disabled marker, custom statusLine & JSON output', () => {
    const pkg = makeFakePkg('2.192.0');
    const isoCfg = mkTmp('cb-beautify-lifecycle-');
    const env = { ...process.env, CODEBUDDY_CONFIG_DIR: isoCfg, CODEBUDDY_HOME: pkg.root };

    fs.writeFileSync(path.join(isoCfg, 'settings.json'), JSON.stringify({ model: 'kimi', customKey: 42 }, null, 2));

    // 1) install
    const rInst = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'install.mjs'), '--preset', 'qingci'], { encoding: 'utf8', env });
    assert.equal(rInst.status, 0, rInst.stderr);
    const sAfterInst = JSON.parse(fs.readFileSync(path.join(isoCfg, 'settings.json'), 'utf8'));
    assert.equal(sAfterInst.theme, undefined, 'install must NOT force theme="dark"');
    assert.equal(sAfterInst.showTokensCounter, undefined, 'install must NOT force showTokensCounter');
    assert.ok(isOwnStatusLine(sAfterInst.statusLine.command));

    // 2) User changes statusLine to a custom command; ensure.mjs must NOT hijack it
    sAfterInst.statusLine = { type: 'command', command: 'echo custom-bar', padding: 1 };
    fs.writeFileSync(path.join(isoCfg, 'settings.json'), JSON.stringify(sAfterInst, null, 2));
    const rEnsCustom = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'ensure.mjs')], { encoding: 'utf8', env });
    assert.equal(rEnsCustom.status, 0, rEnsCustom.stderr);
    assert.equal(rEnsCustom.stdout.trim(), '', 'already-patched ensure must output nothing');
    const sAfterCustom = JSON.parse(fs.readFileSync(path.join(isoCfg, 'settings.json'), 'utf8'));
    assert.equal(sAfterCustom.statusLine.command, 'echo custom-bar');

    // 3) Old plugin cache path IS migrated by ensure.mjs, preserving extra fields
    sAfterCustom.statusLine = { type: 'command', command: '"/usr/bin/node" "/tmp/codebuddy-beautify/1.0.0/lib/statusbar.cjs"', padding: 2 };
    fs.writeFileSync(path.join(isoCfg, 'settings.json'), JSON.stringify(sAfterCustom, null, 2));
    const rEnsMig = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'ensure.mjs')], { encoding: 'utf8', env });
    assert.equal(rEnsMig.status, 0, rEnsMig.stderr);
    const sAfterMig = JSON.parse(fs.readFileSync(path.join(isoCfg, 'settings.json'), 'utf8'));
    assert.ok(sAfterMig.statusLine.command.includes(path.join(pluginRoot, 'lib', 'statusbar.cjs')));
    assert.equal(sAfterMig.statusLine.padding, 2);

    // 4) uninstall --purge reverts dist, removes statusLine, sets disabled marker
    const rUn = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'uninstall.mjs'), '--purge'], { encoding: 'utf8', env });
    assert.equal(rUn.status, 0, rUn.stderr);
    assert.equal(fs.readFileSync(pkg.dist, 'utf8'), fakeBundle);
    assert.equal(fs.existsSync(path.join(isoCfg, 'beautify.json')), false);
    assert.equal(fs.existsSync(path.join(isoCfg, 'settings.json.bak-beautify')), false);

    // 5) ensure.mjs after uninstall MUST NOT reinstall!
    const rEnsAfterUn = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'ensure.mjs')], { encoding: 'utf8', env });
    assert.equal(rEnsAfterUn.status, 0, rEnsAfterUn.stderr);
    assert.equal(rEnsAfterUn.stdout.trim(), '');
    assert.equal(fs.readFileSync(pkg.dist, 'utf8'), fakeBundle, 'ensure must NOT reinstall after uninstall');

    // 6) Clear disabled marker -> ensure.mjs auto-installs and emits JSON systemMessage (no raw text context pollution)
    fs.rmSync(path.join(isoCfg, '.beautify-disabled'), { force: true });
    const rEnsAuto = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'ensure.mjs')], { encoding: 'utf8', env });
    assert.equal(rEnsAuto.status, 0, rEnsAuto.stderr);
    const msg = JSON.parse(rEnsAuto.stdout.trim());
    assert.equal(msg.suppressOutput, true);
    assert.ok(typeof msg.systemMessage === 'string' && msg.systemMessage.includes('beautify'));
  });

  // 6. P2 #14: configure.mjs fails atomically if patch fails (does not write beautify.json)
  test('P2 #14 configure: aborts with exit 1 and keeps beautify.json untouched when dist patch fails', () => {
    const isoCfg = mkTmp('cb-beautify-cfgfail-');
    const badPkg = mkTmp('cb-beautify-badpkg-');
    fs.mkdirSync(path.join(badPkg, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(badPkg, 'package.json'), JSON.stringify({ name: '@tencent-ai/codebuddy-code', version: '2.192.0' }));
    fs.writeFileSync(path.join(badPkg, 'dist', 'codebuddy.js'), '// no theme anchors here');

    const env = { ...process.env, CODEBUDDY_CONFIG_DIR: isoCfg, CODEBUDDY_HOME: badPkg };
    const r = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'configure.mjs'), '--preset', 'warm'], { encoding: 'utf8', env });
    assert.notEqual(r.status, 0, 'configure must exit non-zero when patch fails');
    assert.equal(fs.existsSync(path.join(isoCfg, 'beautify.json')), false, 'must not write beautify.json on patch failure');
  });

  // 7. P1 #5, #6, #7, #8: transcript scanning (real session-meta object, turn-metrics isolation, TaskCreate/Update + deleted, Anthropic cacheBase)
  test('P1 #5/#6/#7/#8 statusbar: real session-meta, turn-metrics isolation, TaskCreate/Update IDs & Anthropic cacheBase', () => {
    const tf = path.join(tmpCfgDir, 'real-transcript.jsonl');
    const t0 = Date.now() - 4000;
    const rows = [
      // Real CodeBuddy v2.192.0 session-meta has contextWindow as object, NOT number
      { type: 'session-meta', contextWindow: { id: 'cw-1', messageId: 'm-1' } },
      // Previous turn & its turn-metrics (must NOT leak into current turn!)
      { type: 'message', role: 'user', timestamp: t0 - 60000, cwd: '/tmp/demo' },
      { type: 'turn-metrics', timestamp: t0 - 30000, durationMs: 999999 },
      // Current turn
      { type: 'message', role: 'user', timestamp: t0, cwd: '/tmp/demo' },
      // Background task turn-metrics inside current turn (must be ignored!)
      { type: 'turn-metrics', timestamp: t0 + 1000, durationMs: 888888, source: 'background-task' },
      // TaskCreate -> function_call_result with real taskId -> TaskUpdate
      { type: 'function_call', callId: 'call_tc_1', name: 'TaskCreate', timestamp: t0 + 100, arguments: JSON.stringify({ subject: 'Fix P0' }) },
      { type: 'function_call_result', callId: 'call_tc_1', name: 'TaskCreate', timestamp: t0 + 150, output: 'Task #1 created successfully' },
      { type: 'function_call', callId: 'call_tc_2', name: 'TaskCreate', timestamp: t0 + 200, arguments: JSON.stringify({ subject: 'Fix P1' }) },
      { type: 'function_call_result', callId: 'call_tc_2', name: 'TaskCreate', timestamp: t0 + 250, output: JSON.stringify({ taskId: '2' }) },
      { type: 'function_call', callId: 'call_tc_3', name: 'TaskCreate', timestamp: t0 + 300, arguments: JSON.stringify({ subject: 'Obsolete task' }) },
      { type: 'function_call_result', callId: 'call_tc_3', name: 'TaskCreate', timestamp: t0 + 350, output: 'id=3' },
      { type: 'function_call', callId: 'call_tu_1', name: 'TaskUpdate', timestamp: t0 + 400, arguments: JSON.stringify({ taskId: '1', status: 'completed' }) },
      { type: 'function_call', callId: 'call_tu_2', name: 'TaskUpdate', timestamp: t0 + 450, arguments: JSON.stringify({ taskId: '2', status: 'in_progress' }) },
      { type: 'function_call', callId: 'call_tu_3', name: 'TaskUpdate', timestamp: t0 + 500, arguments: JSON.stringify({ taskId: '3', status: 'deleted' }) },
      // Anthropic-style split usage: 8000 uncached + 2000 cached = 10000 total => 20.0% hit rate
      { type: 'message', id: 'msg-a', role: 'assistant', timestamp: t0 + 1500, message: { usage: { input_tokens: 8000, output_tokens: 200, cache_read_input_tokens: 2000, cache_creation_input_tokens: 0 } } },
    ];
    fs.writeFileSync(tf, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

    const scan = scanTranscript(tf);
    assert.ok(scan.durationMs < 30000, `must not use previous/background turn-metrics (got ${scan.durationMs})`);
    assert.equal(scan.usage.cacheBase, 10000);
    assert.equal(scan.usage.cacheRead, 2000);
    assert.equal(scan.todos.length, 3);
    assert.equal(scan.todos.find((x) => x.content === 'Fix P0').status, 'completed');
    assert.equal(scan.todos.find((x) => x.content === 'Fix P1').status, 'in_progress');
    assert.equal(scan.todos.find((x) => x.content === 'Obsolete task').status, 'deleted');

    writeConfig(DEFAULT_CONFIG);
    process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'hud';
    process.env.CODEBUDDY_BEAUTIFY_WIDTH = '120';
    const st = stateFromPayload({ model: { id: 'kimi-k3.2-flash' }, cwd: '/tmp/demo', transcript_path: tf });
    assert.equal(st.ctxSize, 0, 'must not fabricate ctxSize from object session-meta');
    const out = stripAnsi(buildParts(st));
    assert.ok(out.includes('20.0%'), `expected 20.0% cache hit, got: ${out}`);
    assert.ok(out.includes('Fix P1 (1/2 · 50%)'), `deleted task must be filtered from todo count, got: ${out}`);
    delete process.env.CODEBUDDY_BEAUTIFY_LAYOUT;
    delete process.env.CODEBUDDY_BEAUTIFY_WIDTH;
  });

  // 8. P1 #10: git branch parsing (dotted branches, empty repo, detached HEAD, ahead/behind)
  test('P1 #10 git: parseGitBranchLine handles dotted branches, empty repo, detached HEAD & ahead/behind', () => {
    assert.deepEqual(parseGitBranchLine('## release/v2.0...origin/release/v2.0 [ahead 2, behind 1]'), {
      branch: 'release/v2.0', ahead: 2, behind: 1,
    });
    assert.deepEqual(parseGitBranchLine('## feat/ui.fix'), {
      branch: 'feat/ui.fix', ahead: 0, behind: 0,
    });
    assert.deepEqual(parseGitBranchLine('## No commits yet on main'), {
      branch: 'main', ahead: 0, behind: 0,
    });
    assert.equal(parseGitBranchLine('## HEAD (no branch)').detached, true);
  });

  // 9. P1 #9 & P2 #17: narrow width caps ALL lines, wide ⚡/emoji width, surrogate-safe truncation, control-char sanitization
  test('P1 #9 & P2 #17 width & safety: all 3 lines <= maxWidth, ⚡=2 cols, emoji safe & OSC/ESC stripped', () => {
    assert.equal(visibleWidth('⚡'), 2);
    assert.equal(visibleWidth('a⚡b'), 4);
    assert.equal(sanitizeText('\x1b]8;;foo://bar\x07click\x1b]8;;\x07\x1b[31mred\x1b[0m'), 'clickred');
    // Surrogate pair truncation must not leave lone surrogate
    const emojiTrunc = truncateToWidth('🚀🔥🎉✨🌟💡🎯', 5);
    assert.ok(!/[\uD800-\uDFFF]/.test(emojiTrunc.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, '')), 'lone surrogate detected');

    writeConfig(DEFAULT_CONFIG);
    process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'hud';
    process.env.CODEBUDDY_BEAUTIFY_WIDTH = '40';
    const out = buildParts({
      model: 'GLM-5.3-Flash-Ultra-Long-Name',
      cwd: '/Users/test/超级长的中文项目路径名称',
      git: { branch: 'release/v2.1.0-rc1', dirty: 5, ahead: 2, behind: 1 },
      prompt: 85900,
      completion: 1240,
      cacheRead: 81000,
      usedPercentage: 88,
      ctxSize: 272000,
      runningTools: [{ name: 'Bash', target: 'very-long-command-name-that-exceeds-40-columns', isAgent: false, status: 'running' }],
      todos: [{ content: '这是一条非常非常长的中文待办事项用于测试窄屏截断', status: 'in_progress' }],
    });
    const lines = out.split('\n');
    assert.equal(lines.length, 3);
    for (let i = 0; i < lines.length; i++) {
      assert.ok(visibleWidth(lines[i]) <= 40, `line ${i + 1} width ${visibleWidth(lines[i])} > 40: ${stripAnsi(lines[i])}`);
    }

    process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'powerline';
    const plOut = buildParts({
      model: 'GLM-5.3-Flash-Ultra-Long-Name',
      cwd: '/Users/test/demo',
      prompt: 50000,
      completion: 500,
      usedPercentage: 50,
      ctxSize: 200000,
    });
    assert.ok(visibleWidth(plOut) <= 40, `powerline width ${visibleWidth(plOut)} > 40`);
    delete process.env.CODEBUDDY_BEAUTIFY_LAYOUT;
    delete process.env.CODEBUDDY_BEAUTIFY_WIDTH;
  });

  // 10. P1 #13 & P2 #15: COLORFGBG auto mode, ChalkFactory 256-color precedence, FORCE_COLOR=0 & TERM=dumb
  test('P1 #13 & P2 #15 terminal color: COLORFGBG auto polarity, COLORTERM > Apple_Terminal, xterm-256color, TERM=dumb', () => {
    const saved = {
      TERM_PROGRAM: process.env.TERM_PROGRAM,
      COLORTERM: process.env.COLORTERM,
      TERM: process.env.TERM,
      FORCE_COLOR: process.env.FORCE_COLOR,
      COLORFGBG: process.env.COLORFGBG,
      CODEBUDDY_BEAUTIFY_TRUECOLOR: process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR,
      CODEBUDDY_BEAUTIFY_THEME: process.env.CODEBUDDY_BEAUTIFY_THEME,
    };
    try {
      delete process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR;
      delete process.env.CODEBUDDY_BEAUTIFY_THEME;
      delete process.env.FORCE_COLOR;
      delete process.env.COLORTERM;

      // Apple_Terminal without COLORTERM => 256-color
      process.env.TERM_PROGRAM = 'Apple_Terminal';
      assert.equal(use256Color(), true);

      // COLORTERM=truecolor overrides Apple_Terminal (aligned with ChalkFactory)
      process.env.COLORTERM = 'truecolor';
      assert.equal(use256Color(), false);

      // xterm-256color without COLORTERM => 256-color
      delete process.env.COLORTERM;
      delete process.env.TERM_PROGRAM;
      process.env.TERM = 'xterm-256color';
      assert.equal(use256Color(), true);

      // TERM=dumb & FORCE_COLOR=0 disable color
      process.env.TERM = 'dumb';
      assert.equal(colorEnabled(), false);
      process.env.TERM = 'xterm-256color';
      process.env.FORCE_COLOR = '0';
      assert.equal(colorEnabled(), false);

      // COLORFGBG auto polarity detection when settings.theme is auto/unset
      fs.writeFileSync(settingsPath(), JSON.stringify({ theme: 'auto' }));
      process.env.COLORFGBG = '0;15';
      assert.equal(activeThemeMode(), 'light');
      process.env.COLORFGBG = '15;0';
      assert.equal(activeThemeMode(), 'dark');

      // rgbTo256 boundary checks
      assert.equal(rgbTo256(0, 0, 0), 16);
      assert.equal(rgbTo256(255, 255, 255), 231);
    } finally {
      for (const [k, v] of Object.entries(saved)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      try { fs.rmSync(settingsPath(), { force: true }); } catch { /* ignore */ }
    }
  });

  // 11. P1 #8: payload current_usage vs cumulative total_input_tokens + powerline diff/cost
  test('statusbar: payload current_usage cache hit rate & powerline diff/cost/output_style/>200k', () => {
    writeConfig(DEFAULT_CONFIG);
    const st = stateFromPayload({
      model: { id: 'kimi-k3.2-flash', display_name: 'Kimi-K3.2-Flash' },
      cwd: '/tmp/sub',
      output_style: { name: 'concise' },
      exceeds_200k_tokens: true,
      context_window: {
        total_input_tokens: 500000,
        total_output_tokens: 8000,
        used_percentage: 78,
        context_window_size: 272000,
        current_usage: {
          input_tokens: 1000,
          output_tokens: 200,
          cache_creation_input_tokens: 1000,
          cache_read_input_tokens: 8000,
        },
      },
    });
    assert.equal(st.cacheBase, 10000);
    assert.equal(st.cacheRead, 8000);

    process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'powerline';
    process.env.CODEBUDDY_BEAUTIFY_WIDTH = '180';
    const pl = stripAnsi(buildParts({ ...st, linesAdded: 42, linesRemoved: 7, costUsd: 0.15 }));
    assert.ok(pl.includes('80.0%'));
    assert.ok(pl.includes('+42/-7'));
    assert.ok(pl.includes('$0.15'));
    assert.ok(pl.includes('>200k'));
    assert.ok(pl.includes('concise'));
    delete process.env.CODEBUDDY_BEAUTIFY_LAYOUT;
    delete process.env.CODEBUDDY_BEAUTIFY_WIDTH;
  });

  // 12. R1/R4/R5/R6 regressions: >30s active turn duration & cache hit refresh, withStatusline:false self-heal, custom pluginRoot, ✨ width
  test('R1/R4/R5/R6 regressions: >30s duration refresh, withStatusline=false, custom pluginRoot & ✨ width', () => {
    assert.equal(visibleWidth('✨'), 2);

    // R5: custom directory name matched via pluginRoot
    const customRoot = '/Users/test/custom-cb-theme';
    assert.equal(isOwnStatusLine(`"/usr/local/bin/node" "${customRoot}/lib/statusbar.cjs"`, customRoot), true);
    assert.equal(isOwnStatusLine('echo other-statusline', customRoot), false);

    // R1: >30s elapsed active turn without new transcript lines must NOT freeze or shrink (both cold scan & warm cache hit)
    const tf = path.join(tmpCfgDir, 'r1-transcript.jsonl');
    const t0 = Date.now() - 45000;
    const rows = [
      { type: 'message', role: 'user', timestamp: t0, cwd: '/tmp/demo' },
      { type: 'message', id: 'msg-r1', role: 'assistant', timestamp: t0 + 1000, message: { usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
    ];
    fs.writeFileSync(tf, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    const scanCold = scanTranscript(tf);
    assert.ok(scanCold.durationMs >= 40000, `cold scan >30s duration should stay >=40s, got ${scanCold.durationMs}`);
    const scanWarm = scanTranscript(tf);
    assert.ok(scanWarm.durationMs >= scanCold.durationMs, `warm cache hit should not shrink duration (${scanWarm.durationMs} < ${scanCold.durationMs})`);

    // R4: install --no-statusline persists withStatusline=false, and ensure.mjs respects it on auto-reinstall
    const pkg = makeFakePkg('2.192.0');
    const isoCfg = mkTmp('cb-beautify-r4-');
    const env = { ...process.env, CODEBUDDY_CONFIG_DIR: isoCfg, CODEBUDDY_HOME: pkg.root };
    fs.writeFileSync(path.join(isoCfg, 'settings.json'), JSON.stringify({ model: 'kimi' }, null, 2));

    const rInst = spawnSync(
      process.execPath,
      [path.join(pluginRoot, 'scripts', 'install.mjs'), '--preset', 'qingci', '--no-statusline'],
      { encoding: 'utf8', env },
    );
    assert.equal(rInst.status, 0, rInst.stderr);
    const cfgSaved = JSON.parse(fs.readFileSync(path.join(isoCfg, 'beautify.json'), 'utf8'));
    assert.equal(cfgSaved.withStatusline, false);
    const sAfterInst = JSON.parse(fs.readFileSync(path.join(isoCfg, 'settings.json'), 'utf8'));
    assert.equal(sAfterInst.statusLine, undefined, '--no-statusline must not write statusLine');

    // Revert dist to simulate upgrade, then run ensure.mjs -> must reinstall theme without writing statusLine
    fs.writeFileSync(pkg.dist, fakeBundle);
    const rEns = spawnSync(process.execPath, [path.join(pluginRoot, 'scripts', 'ensure.mjs')], { encoding: 'utf8', env });
    assert.equal(rEns.status, 0, rEns.stderr);
    const sAfterEns = JSON.parse(fs.readFileSync(path.join(isoCfg, 'settings.json'), 'utf8'));
    assert.equal(sAfterEns.statusLine, undefined, 'ensure must preserve withStatusline=false preference');
  });
} finally {
  if (prevCfgDir === undefined) delete process.env.CODEBUDDY_CONFIG_DIR;
  else process.env.CODEBUDDY_CONFIG_DIR = prevCfgDir;
}

if (!process.exitCode) {
  process.stdout.write(`\nAll ${passed} tests passed!\n`);
}
