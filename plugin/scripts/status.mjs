#!/usr/bin/env node
// 体检：报告主题补丁、beautify.json、settings 配置，并渲染一次多行 HUD 状态栏预览。
// 用法: node scripts/status.mjs
import fs from 'node:fs';
import { createRequire } from 'node:module';
import {
  locatePackage,
  readPackageVersion,
  distPath,
  settingsPath,
  readSettings,
} from '../lib/locate.mjs';
import { inspect, PRESETS } from '../lib/theme.mjs';
import { readConfig, configPath, isAutoEnsureDisabled } from '../lib/config.mjs';

const require = createRequire(import.meta.url);

function main() {
  const pkg = locatePackage();
  const version = readPackageVersion(pkg);
  const dist = distPath(pkg);
  const cfg = readConfig();
  const info = inspect(dist, cfg.preset);
  let settings = {};
  let settingsErr = '';
  try {
    settings = readSettings();
  } catch (err) {
    settingsErr = err.message;
  }
  const sl = settings.statusLine || {};
  const presetMeta = PRESETS[cfg.preset] || PRESETS.obsidian;

  const toggleFlags = [
    ['activity', cfg.showActivity],
    ['todos', cfg.showTodos],
    ['speed', cfg.showSpeed],
    ['diff', cfg.showDiff],
    ['effort', cfg.showEffort],
    ['perm', cfg.showPermission],
    ['cost', cfg.showCost],
    ['cache', cfg.showCache],
  ].map(([k, v]) => `${k}:${v ? 'on' : 'off'}`).join(' ');

  const rows = [
    ['codebuddy', version],
    ['package', pkg],
    ['dist', `${info.ok ? (info.patched ? `已打补丁 (${info.preset || cfg.preset})` : `未打补丁${info.preset ? ` (当前: ${info.preset})` : ''}`) : '结构不匹配（' + info.reason + '）'} · ${fs.existsSync(dist) ? fs.statSync(dist).size : 0} B`],
    ['备份', info.ok && info.hasBackup ? info.backup : '无'],
    ['主题配色', info.ok
      ? `${info.patchedCount}/${info.total}  ` + Object.entries(info.themes).map(([k, v]) => `${k}${v ? '✓' : '✗'}`).join(' ')
      : '(未检测)'],
    ['预设配置', `${presetMeta.label} (${cfg.preset}) · layout=${cfg.layout} · style=${cfg.style} · autoEnsure=${isAutoEnsureDisabled() ? 'off' : 'on'}`],
    ['模块开关', toggleFlags],
    ['beautify', configPath()],
    ['theme', settingsErr ? `(解析失败: ${settingsErr})` : (settings.theme || '(auto/默认)')],
    ['statusLine', sl.command ? `${sl.command}${sl.padding !== undefined ? '  padding=' + sl.padding : ''}` : '(未配置)'],
    ['settings', settingsPath()],
    ['NO_COLOR', process.env.NO_COLOR === undefined ? '未设置' : process.env.NO_COLOR],
  ];
  for (const [k, v] of rows) process.stdout.write(`${k.padEnd(11)}${v}\n`);

  const { buildParts } = require('../lib/statusbar.cjs');
  const preview = buildParts({
    model: 'GLM-5.3-Flash',
    cwd: process.cwd(),
    prompt: 85900,
    completion: 549,
    cacheRead: 85000,
    usedPercentage: 32,
    ctxSize: 272000,
    effort: 'high',
    permissionMode: 'acceptEdits',
    linesAdded: 128,
    linesRemoved: 24,
    speed: 62.4,
    costUsd: 0.04,
    turnCalls: 17,
    lastTool: 'Bash',
    runningTools: [{ name: 'Bash', target: 'npm test', isAgent: false, status: 'running' }],
    runningAgents: [],
    completedTools: [['Read', 6], ['Edit', 4], ['Grep', 3]],
    todos: [
      { content: '迁移 oh-my-claude 配色与多行 HUD', status: 'completed' },
      { content: '验证 CodeBuddy CLI 2.192 兼容性', status: 'in_progress' },
      { content: '推送发布 v2.1.0', status: 'pending' },
    ],
    durationMs: 345000,
  });

  process.stdout.write('\n预览\n');
  for (const line of preview.split('\n')) {
    process.stdout.write('  ' + line + '\n');
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`检查失败：${err.message}\n`);
  process.exit(1);
}
