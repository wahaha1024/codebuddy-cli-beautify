#!/usr/bin/env node
// 自动化测试套件：覆盖 palettes / config / theme 补丁与切换 / statusbar 多行渲染 / transcript 解析 / CLI 脚本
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
  stripAnsi,
  visibleWidth,
  rgbTo256,
  use256Color,
} = require(path.join(pluginRoot, 'lib', 'statusbar.cjs'));
const { inspect, applyTheme, revertTheme, buildTheme } = await import(path.join(pluginRoot, 'lib', 'theme.mjs'));
const { readConfig, writeConfig, normalizeConfig, DEFAULT_CONFIG } = await import(path.join(pluginRoot, 'lib', 'config.mjs'));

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

process.stdout.write('Running codebuddy-cli-beautify v2 test suite...\n');

// 1. Palettes
test('palettes: all 4 presets have complete dark/light/colorblind/hud/powerline/marks', () => {
  assert.deepEqual(PRESET_NAMES, ['obsidian', 'qingci', 'warm', 'night-blue']);
  for (const name of PRESET_NAMES) {
    const p = resolvePreset(name);
    assert.equal(p.name, name);
    assert.ok(p.marks.dark && p.marks.light);
    for (const mode of ['dark', 'darkColorblind', 'light', 'lightColorblind']) {
      const built = buildTheme(p[mode], mode.startsWith('light') ? 'light' : 'dark');
      const json = JSON.stringify(built);
      assert.ok(json.includes(p.marks[mode.startsWith('light') ? 'light' : 'dark']), `${name}/${mode} mark missing`);
    }
    assert.ok(p.hud.dark.model && p.hud.light.model);
    assert.ok(p.powerline.dark.bg.accent && p.powerline.light.bg.accent);
  }
  assert.equal(resolvePreset('unknown-name').name, 'obsidian');
});

// 2. Config read/write/normalize in isolated temp dir
const tmpCfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-beautify-test-cfg-'));
const prevCfgDir = process.env.CODEBUDDY_CONFIG_DIR;
process.env.CODEBUDDY_CONFIG_DIR = tmpCfgDir;

test('config: normalizeConfig handles defaults & invalid inputs', () => {
  const c = normalizeConfig({ preset: 'qingci', layout: 'powerline', style: 'nerd', showTodos: false, preset2: 'x' });
  assert.equal(c.preset, 'qingci');
  assert.equal(c.layout, 'powerline');
  assert.equal(c.style, 'nerd');
  assert.equal(c.showTodos, false);
  assert.equal(c.showActivity, true);

  const fallback = normalizeConfig({ preset: 'bad', layout: 'bad', style: 'bad' });
  assert.deepEqual(fallback, DEFAULT_CONFIG);
});

test('config: writeConfig persists & readConfig restores', () => {
  const saved = writeConfig({ preset: 'warm', layout: 'compact', showCost: false });
  assert.equal(saved.preset, 'warm');
  assert.equal(saved.layout, 'compact');
  assert.equal(saved.showCost, false);
  const loaded = readConfig();
  assert.deepEqual(loaded, saved);
});

// 3. Theme patching / preset switching / reverting on synthetic bundle
const tmpDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cb-beautify-test-dist-'));
const fakeDist = path.join(tmpDistDir, 'codebuddy.js');
const dummyColors = '{brand:"#28B894",logo:{edge:"#28B894"}}';
const fakeBundle = [
  'var a={name:"dark",colors:' + dummyColors + '},',
  'b={name:"dark-ansi",colors:' + dummyColors + '},',
  'c={name:"dark-colorblind",colors:' + dummyColors + '},',
  'd={name:"light",colors:' + dummyColors + '},',
  'e={name:"light-ansi",colors:' + dummyColors + '},',
  'f={name:"light-colorblind",colors:' + dummyColors + '};',
].join('');
fs.writeFileSync(fakeDist, fakeBundle);

test('theme: inspect -> apply obsidian -> switch qingci -> switch warm -> switch night-blue -> revert', () => {
  const before = inspect(fakeDist);
  assert.equal(before.ok, true);
  assert.equal(before.patched, false);
  assert.equal(before.patchedCount, 0);

  for (const preset of PRESET_NAMES) {
    const r = applyTheme(fakeDist, { preset });
    assert.equal(r.changed, true);
    assert.equal(r.preset, preset);
    const after = inspect(fakeDist, preset);
    assert.equal(after.ok, true);
    assert.equal(after.patched, true);
    assert.equal(after.preset, preset);
    assert.equal(after.patchedCount, 6);
  }

  // Idempotent re-apply
  const idem = applyTheme(fakeDist, { preset: 'night-blue' });
  assert.equal(idem.changed, false);

  // Revert restores exact original content
  const rev = revertTheme(fakeDist);
  assert.equal(rev.changed, true);
  assert.equal(fs.readFileSync(fakeDist, 'utf8'), fakeBundle);
});

// 4. Statusbar rendering across all presets, modes, layouts, and CJK width truncation
const sampleState = {
  model: 'GLM-5.3-Flash',
  cwd: '/Users/test/代码项目',
  git: { branch: 'feat/hud-v2', dirty: 3, ahead: 1, behind: 0 },
  prompt: 85900,
  completion: 1240,
  cacheRead: 81000,
  usedPercentage: 32,
  ctxSize: 272000,
  effort: 'max',
  permissionMode: 'acceptEdits',
  linesAdded: 120,
  linesRemoved: 18,
  speed: 64.5,
  costUsd: 0.04,
  turnCalls: 8,
  lastTool: 'Bash',
  runningTools: [{ name: 'Bash', target: 'npm test', isAgent: false, status: 'running' }],
  runningAgents: [{ name: 'Agent', target: 'inspect', isAgent: true, status: 'running' }],
  completedTools: [['Read', 5], ['Edit', 3]],
  todos: [
    { content: '完成第一阶段', status: 'completed' },
    { content: '这是一条非常非常长的中文待办事项用于测试终端列宽自动截断功能', status: 'in_progress' },
    { content: '提交代码', status: 'pending' },
  ],
  durationMs: 125000,
};

test('statusbar: hud renders 3 lines, compact & powerline render 1 line across all presets & themes', () => {
  for (const preset of PRESET_NAMES) {
    for (const themeMode of ['dark', 'light']) {
      process.env.CODEBUDDY_BEAUTIFY_PRESET = preset;
      process.env.CODEBUDDY_BEAUTIFY_THEME = themeMode;
      process.env.CODEBUDDY_BEAUTIFY_WIDTH = '120';

      process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'hud';
      const hudOut = buildParts(sampleState);
      const hudLines = hudOut.split('\n');
      assert.equal(hudLines.length, 3, `${preset}/${themeMode} hud should have 3 lines`);
      assert.ok(stripAnsi(hudLines[0]).includes('GLM-5.3-Flash'));
      assert.ok(stripAnsi(hudLines[1]).includes('Bash'));
      assert.ok(stripAnsi(hudLines[2]).includes('1/3'));

      process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'compact';
      const compactOut = buildParts(sampleState);
      assert.equal(compactOut.split('\n').length, 1);

      process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'powerline';
      const plOut = buildParts(sampleState);
      assert.equal(plOut.split('\n').length, 1);
      assert.ok(stripAnsi(plOut).includes('GLM-5.3-Flash'));
    }
  }
  delete process.env.CODEBUDDY_BEAUTIFY_PRESET;
  delete process.env.CODEBUDDY_BEAUTIFY_THEME;
  delete process.env.CODEBUDDY_BEAUTIFY_LAYOUT;
});

test('statusbar: CJK todo truncation respects narrow terminal width', () => {
  process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'hud';
  process.env.CODEBUDDY_BEAUTIFY_WIDTH = '48';
  const out = buildParts(sampleState);
  const todoLine = out.split('\n')[2];
  assert.ok(visibleWidth(todoLine) <= 48, `todoLine width ${visibleWidth(todoLine)} > 48`);
  delete process.env.CODEBUDDY_BEAUTIFY_LAYOUT;
  delete process.env.CODEBUDDY_BEAUTIFY_WIDTH;
});

// 5. Transcript scanning & stdin CLI invocation
test('statusbar: scanTranscript extracts session-meta ctxSize, tools, todos, usage, speed', () => {
  const tf = path.join(tmpCfgDir, 'sample-transcript.jsonl');
  const t0 = 1700000000000;
  const rows = [
    { type: 'session-meta', contextWindow: 200000 },
    { type: 'message', role: 'user', timestamp: t0, cwd: '/tmp/demo' },
    { type: 'function_call', callId: 'c1', name: 'TodoWrite', timestamp: t0 + 100, arguments: JSON.stringify({ todos: [{ content: 'Step 1', status: 'completed' }, { content: 'Step 2', status: 'in_progress' }] }) },
    { type: 'function_call_result', callId: 'c1', name: 'TodoWrite', timestamp: t0 + 200 },
    { type: 'function_call', callId: 'c2', name: 'Read', timestamp: t0 + 300, arguments: JSON.stringify({ file_path: '/tmp/demo/index.js' }) },
    { type: 'function_call_result', callId: 'c2', name: 'Read', timestamp: t0 + 400 },
    { type: 'function_call', callId: 'c3', name: 'Bash', timestamp: t0 + 500, arguments: JSON.stringify({ command: 'npm test' }) },
    { type: 'message', role: 'assistant', timestamp: t0 + 2500, providerData: { requestModelName: 'kimi-k3.2-flash', rawUsage: { prompt_tokens: 50000, completion_tokens: 200, prompt_cache_hit_tokens: 45000 } } },
  ];
  fs.writeFileSync(tf, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');

  const scan = scanTranscript(tf);
  assert.equal(scan.ctxSize, 200000);
  assert.equal(scan.model, 'kimi-k3.2-flash');
  assert.equal(scan.runningTools.length, 1);
  assert.equal(scan.runningTools[0].name, 'Bash');
  assert.equal(scan.completedTools.find(([n]) => n === 'Read')[1], 1);
  assert.equal(scan.todos.length, 2);
  assert.ok(scan.speed > 0);

  const payload = {
    model: { id: 'kimi-k3.2-flash' },
    cwd: '/tmp/demo',
    transcript_path: tf,
    permission_mode: 'acceptEdits',
  };
  const r = spawnSync(process.execPath, [path.join(pluginRoot, 'lib', 'statusbar.cjs')], {
    input: JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, CODEBUDDY_CONFIG_DIR: tmpCfgDir, CODEBUDDY_BEAUTIFY_LAYOUT: 'hud' },
  });
  assert.equal(r.status, 0);
  const outLines = r.stdout.trim().split('\n');
  assert.equal(outLines.length, 3);
  assert.ok(stripAnsi(outLines[0]).includes('kimi-k3.2-flash'));
  assert.ok(stripAnsi(outLines[1]).includes('Bash'));
  assert.ok(stripAnsi(outLines[2]).includes('Step 2'));
});

// 6. CLI scripts smoke test
test('CLI scripts: configure.mjs --preset/--layout/--toggle/--no-patch works', () => {
  const r = spawnSync(
    process.execPath,
    [path.join(pluginRoot, 'scripts', 'configure.mjs'), '--preset', 'qingci', '--layout', 'hud', '--style', 'unicode', '--toggle', 'todos=on', '--no-patch'],
    { encoding: 'utf8', env: { ...process.env, CODEBUDDY_CONFIG_DIR: tmpCfgDir } },
  );
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('preset=qingci'));
  const cfg = JSON.parse(fs.readFileSync(path.join(tmpCfgDir, 'beautify.json'), 'utf8'));
  assert.equal(cfg.preset, 'qingci');
  assert.equal(cfg.layout, 'hud');
  assert.equal(cfg.showTodos, true);
});

// 7. Cache hit rate accuracy: current_usage vs session total_input_tokens + native payload fields
test('statusbar: cache hit rate uses turn current_usage (not cumulative total) & renders output_style / exceeds_200k', () => {
  writeConfig(DEFAULT_CONFIG);
  const st = stateFromPayload({
    model: { id: 'kimi-k3.2-flash', display_name: 'Kimi-K3.2-Flash' },
    cwd: '/tmp/sub',
    workspace: { current_dir: '/tmp/sub', project_dir: '/tmp' },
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
  assert.equal(st.projectDir, '/tmp');
  assert.equal(st.outputStyle, 'concise');
  assert.equal(st.exceeds200k, true);
  assert.equal(st.cacheBase, 10000);
  assert.equal(st.cacheRead, 8000);

  process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'hud';
  process.env.CODEBUDDY_BEAUTIFY_WIDTH = '140';
  const rendered = stripAnsi(buildParts(st));
  assert.ok(rendered.includes('80.0%'), `expected 80.0% cache hit, got: ${rendered}`);
  assert.ok(rendered.includes('{concise}'), `expected {concise}, got: ${rendered}`);
  assert.ok(rendered.includes('>200k'), `expected >200k alert, got: ${rendered}`);

  process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'powerline';
  process.env.CODEBUDDY_BEAUTIFY_WIDTH = '180';
  const plRendered = stripAnsi(buildParts({ ...st, linesAdded: 42, linesRemoved: 7, costUsd: 0.15 }));
  assert.ok(plRendered.includes('+42/-7'), `expected +42/-7 in powerline, got: ${plRendered}`);
  assert.ok(plRendered.includes('$0.15'), `expected $0.15 in powerline, got: ${plRendered}`);
  assert.ok(plRendered.includes('>200k'), `expected >200k in powerline, got: ${plRendered}`);
  assert.ok(plRendered.includes('concise'), `expected concise in powerline, got: ${plRendered}`);

  delete process.env.CODEBUDDY_BEAUTIFY_LAYOUT;
  delete process.env.CODEBUDDY_BEAUTIFY_WIDTH;
});

// 8. Fallback cache hit rate when current_usage is absent (uses transcript scan, not cumulative total)
test('statusbar: when current_usage missing, cacheBase falls back to transcript scan instead of total_input_tokens', () => {
  const tf = path.join(tmpCfgDir, 'cache-fallback.jsonl');
  fs.writeFileSync(tf, JSON.stringify({
    type: 'message',
    role: 'assistant',
    providerData: { rawUsage: { prompt_tokens: 10000, completion_tokens: 100, prompt_cache_hit_tokens: 6000 } },
  }) + '\n');
  const st = stateFromPayload({
    model: { id: 'glm-5.3' },
    cwd: '/tmp',
    transcript_path: tf,
    context_window: { total_input_tokens: 200000, total_output_tokens: 4000, used_percentage: 20, context_window_size: 200000 },
  });
  assert.equal(st.cacheBase, 10000);
  assert.equal(st.cacheRead, 6000);
  const rendered = stripAnsi(buildParts(st));
  assert.ok(rendered.includes('60.0%'), `expected 60.0% cache hit, got: ${rendered}`);
});

// 9. Apple_Terminal 256-color fallback & light theme background inheritance
test('statusbar & theme: Apple_Terminal downgrades to 256-color ANSI & light theme inherits terminal background', () => {
  assert.equal(buildTheme(PRESETS.qingci.light, 'light').background, '');
  assert.equal(buildTheme(PRESETS.obsidian.light, 'light').background, '');

  // rgbTo256 sanity checks (pure black/white/gray/color)
  assert.equal(rgbTo256(0, 0, 0), 16);
  assert.equal(rgbTo256(255, 255, 255), 231);
  assert.ok(rgbTo256(128, 128, 128) >= 232 && rgbTo256(128, 128, 128) <= 255);

  const prevTermProg = process.env.TERM_PROGRAM;
  const prevTruecolor = process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR;
  const prevColorterm = process.env.COLORTERM;
  try {
    delete process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR;
    delete process.env.COLORTERM;
    process.env.TERM_PROGRAM = 'Apple_Terminal';
    assert.equal(use256Color(), true);

    process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'hud';
    const out256 = buildParts(sampleState);
    assert.ok(out256.includes('\x1b[38;5;'), 'expected 256-color foreground escape');
    assert.ok(!out256.includes('\x1b[38;2;'), 'must not emit 24-bit foreground escape in Apple_Terminal');

    process.env.CODEBUDDY_BEAUTIFY_LAYOUT = 'powerline';
    const pl256 = buildParts(sampleState);
    assert.ok(pl256.includes('\x1b[48;5;'), 'expected 256-color background escape');
    assert.ok(!pl256.includes('\x1b[48;2;'), 'must not emit 24-bit background escape in Apple_Terminal');

    process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR = '1';
    assert.equal(use256Color(), false);
    const forcedTrue = buildParts(sampleState);
    assert.ok(forcedTrue.includes('\x1b[38;2;'), 'CODEBUDDY_BEAUTIFY_TRUECOLOR=1 should force 24-bit');
  } finally {
    delete process.env.CODEBUDDY_BEAUTIFY_LAYOUT;
    if (prevTermProg === undefined) delete process.env.TERM_PROGRAM;
    else process.env.TERM_PROGRAM = prevTermProg;
    if (prevTruecolor === undefined) delete process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR;
    else process.env.CODEBUDDY_BEAUTIFY_TRUECOLOR = prevTruecolor;
    if (prevColorterm === undefined) delete process.env.COLORTERM;
    else process.env.COLORTERM = prevColorterm;
  }
});

// Cleanup
if (prevCfgDir === undefined) delete process.env.CODEBUDDY_CONFIG_DIR;
else process.env.CODEBUDDY_CONFIG_DIR = prevCfgDir;
fs.rmSync(tmpCfgDir, { recursive: true, force: true });
fs.rmSync(tmpDistDir, { recursive: true, force: true });

if (!process.exitCode) {
  process.stdout.write(`\nAll ${passed} tests passed!\n`);
}
