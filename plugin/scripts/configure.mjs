#!/usr/bin/env node
// 配置与热切换工具：切换预设主题、HUD 布局、符号风格、模块开关，并先打补丁成功后再落盘 beautify.json。
// 用法：
//   node scripts/configure.mjs --list
//   node scripts/configure.mjs --preset qingci --layout hud --style nerd
//   node scripts/configure.mjs --toggle todos=off --toggle speed=on
//   node scripts/configure.mjs --enable | --disable
//   node scripts/configure.mjs --reset
//   node scripts/configure.mjs --preview
import { createRequire } from 'node:module';
import { locatePackage, distPath } from '../lib/locate.mjs';
import { applyTheme, PRESETS, PRESET_NAMES } from '../lib/theme.mjs';
import {
  DEFAULT_CONFIG,
  LAYOUT_NAMES,
  STYLE_NAMES,
  configPath,
  readConfig,
  writeConfig,
  setDisabledMarker,
  isAutoEnsureDisabled,
} from '../lib/config.mjs';

const require = createRequire(import.meta.url);

const TOGGLE_MAP = {
  activity: 'showActivity',
  todos: 'showTodos',
  speed: 'showSpeed',
  diff: 'showDiff',
  effort: 'showEffort',
  permission: 'showPermission',
  perm: 'showPermission',
  cost: 'showCost',
  cache: 'showCache',
};

const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes('--' + name);
const getOpt = (name) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null;
};
const getAllOpts = (name) => {
  const out = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--' + name && argv[i + 1]) out.push(argv[i + 1]);
  }
  return out;
};

function renderPreview() {
  const { buildParts } = require('../lib/statusbar.cjs');
  return buildParts({
    model: 'GLM-5.3-Flash',
    cwd: process.cwd(),
    prompt: 85900,
    completion: 549,
    cacheRead: 85000,
    usedPercentage: 32,
    ctxSize: 272000,
    effort: 'high',
    permissionMode: 'acceptEdits',
    linesAdded: 86,
    linesRemoved: 12,
    speed: 58.2,
    costUsd: 0.03,
    turnCalls: 9,
    lastTool: 'Edit',
    runningTools: [{ name: 'Edit', target: 'statusbar.cjs', isAgent: false, status: 'running' }],
    runningAgents: [],
    completedTools: [['Read', 4], ['Bash', 2]],
    todos: [
      { content: '适配多行 HUD 布局', status: 'completed' },
      { content: '验证 4 套预设主题', status: 'in_progress' },
    ],
    durationMs: 142000,
  });
}

function showUsageAndState() {
  const cfg = readConfig();
  const autoEnsure = !isAutoEnsureDisabled();
  process.stdout.write(`配置文件: ${configPath()} (自动自愈: ${autoEnsure ? '已启用' : '已停用'})\n\n`);
  process.stdout.write('可用预设 (--preset):\n');
  for (const name of PRESET_NAMES) {
    const mark = cfg.preset === name ? '*' : ' ';
    process.stdout.write(`  ${mark} ${name.padEnd(12)} ${PRESETS[name].label} — ${PRESETS[name].description}\n`);
  }
  process.stdout.write(`\n可用布局 (--layout): ${LAYOUT_NAMES.map((x) => (x === cfg.layout ? `[${x}]` : x)).join('  ')}\n`);
  process.stdout.write(`可用符号 (--style):  ${STYLE_NAMES.map((x) => (x === cfg.style ? `[${x}]` : x)).join('  ')}\n`);
  process.stdout.write('\n模块开关 (--toggle key=on|off):\n');
  for (const [alias, field] of Object.entries(TOGGLE_MAP)) {
    if (alias === 'perm') continue;
    process.stdout.write(`  ${alias.padEnd(12)} ${cfg[field] ? 'on' : 'off'}\n`);
  }
  process.stdout.write('\n预览:\n');
  for (const line of renderPreview().split('\n')) {
    process.stdout.write('  ' + line + '\n');
  }
}

function main() {
  if (hasFlag('help') || hasFlag('h')) {
    process.stdout.write([
      '用法: node scripts/configure.mjs [选项]',
      '  --list                         查看所有预设、布局、符号与当前配置',
      '  --preset <name>                切换配色预设 (obsidian|qingci|warm|night-blue) 并同步打补丁',
      '  --layout <name>                切换状态栏布局 (hud|powerline|compact)',
      '  --style <name>                 切换符号风格 (nerd|unicode|ascii)',
      '  --toggle <key=on|off>          开关 HUD 模块 (activity/todos/speed/diff/effort/permission/cost/cache)',
      '  --enable / --disable           启用或停用 SessionStart 自动自愈',
      '  --no-patch                     仅改写 beautify.json，不自动重打 dist/codebuddy.js',
      '  --reset                        恢复默认配置',
      '  --preview                      输出当前配置的 HUD 预览',
    ].join('\n') + '\n');
    return;
  }

  if (argv.length === 0 || hasFlag('list') || hasFlag('show')) {
    showUsageAndState();
    return;
  }

  const patch = {};
  if (hasFlag('reset')) {
    Object.assign(patch, DEFAULT_CONFIG);
  }
  if (hasFlag('enable')) patch.enabled = true;
  if (hasFlag('disable')) patch.enabled = false;

  const preset = getOpt('preset');
  if (preset) {
    const p = preset.toLowerCase();
    if (!PRESET_NAMES.includes(p)) {
      throw new Error(`未知预设 "${preset}"，可选：${PRESET_NAMES.join(' / ')}`);
    }
    patch.preset = p;
    if (patch.enabled === undefined) patch.enabled = true;
  }

  const layout = getOpt('layout');
  if (layout) {
    const l = layout.toLowerCase();
    if (!LAYOUT_NAMES.includes(l)) {
      throw new Error(`未知布局 "${layout}"，可选：${LAYOUT_NAMES.join(' / ')}`);
    }
    patch.layout = l;
  }

  const style = getOpt('style');
  if (style) {
    const s = style.toLowerCase();
    if (!STYLE_NAMES.includes(s)) {
      throw new Error(`未知符号风格 "${style}"，可选：${STYLE_NAMES.join(' / ')}`);
    }
    patch.style = s;
  }

  for (const raw of getAllOpts('toggle')) {
    const [k, v] = String(raw).split('=');
    const field = TOGGLE_MAP[(k || '').trim().toLowerCase()];
    if (!field) throw new Error(`未知模块 "${k}"，可选：activity/todos/speed/diff/effort/permission/cost/cache`);
    const val = (v || '').trim().toLowerCase();
    if (val === 'on' || val === 'true' || val === '1') patch[field] = true;
    else if (val === 'off' || val === 'false' || val === '0') patch[field] = false;
    else throw new Error(`无效开关值 "${raw}"，请用 key=on 或 key=off`);
  }

  // 先执行 dist 主题补丁，成功后再落盘 beautify.json，避免 TUI 与状态栏预设分裂
  let patchResult = null;
  if ((patch.preset || hasFlag('reset')) && !hasFlag('no-patch')) {
    const targetPreset = patch.preset || DEFAULT_CONFIG.preset;
    const dist = distPath(locatePackage());
    patchResult = applyTheme(dist, { preset: targetPreset, force: false });
  }

  if (patch.enabled === true) setDisabledMarker(false);
  else if (patch.enabled === false) setDisabledMarker(true);

  const updated = Object.keys(patch).length ? writeConfig(patch) : readConfig();
  process.stdout.write(`已更新配置: ${configPath()}\n`);
  process.stdout.write(`  preset=${updated.preset}  layout=${updated.layout}  style=${updated.style}  enabled=${updated.enabled}\n`);

  if (patchResult) {
    process.stdout.write(
      patchResult.changed
        ? `  主题补丁: 已切换到 ${updated.preset}（重启 codebuddy 生效）\n`
        : `  主题补丁: 已是 ${updated.preset}（无需重打）\n`
    );
  }

  if (hasFlag('preview') || Object.keys(patch).length > 0) {
    process.stdout.write('\n预览:\n');
    for (const line of renderPreview().split('\n')) {
      process.stdout.write('  ' + line + '\n');
    }
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`配置失败：${err.message}\n`);
  process.exit(1);
}
