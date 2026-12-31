#!/usr/bin/env node
// 一键安装：给 codebuddy 打多预设配色（obsidian/qingci/warm/night-blue）+ 挂上多行 HUD / Powerline 状态栏。
// 用法: node scripts/install.mjs [--preset obsidian|qingci|warm|night-blue] [--layout hud|powerline|compact] [--style nerd|unicode|ascii] [--dry-run] [--force] [--no-theme] [--no-statusline]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  locatePackage,
  readPackageVersion,
  distPath,
  settingsPath,
  updateSettings,
} from '../lib/locate.mjs';
import { applyTheme, inspect, PRESET_NAMES, PRESETS } from '../lib/theme.mjs';
import {
  readConfig,
  writeConfig,
  setDisabledMarker,
  configPath,
  LAYOUT_NAMES,
  STYLE_NAMES,
} from '../lib/config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, '..');
const statusbar = path.join(pluginRoot, 'lib', 'statusbar.cjs');

const argv = process.argv.slice(2);
const flag = (name) => argv.includes('--' + name);
const opt = (name, fallback) => {
  const i = argv.indexOf('--' + name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback;
};

const dryRun = flag('dry-run');
const force = flag('force');
const withTheme = !flag('no-theme');
const withStatus = !flag('no-statusline');

function main() {
  const currentCfg = readConfig();
  const preset = opt('preset', process.env.CODEBUDDY_BEAUTIFY_PRESET || currentCfg.preset || 'obsidian').toLowerCase();
  const layout = opt('layout', process.env.CODEBUDDY_BEAUTIFY_LAYOUT || currentCfg.layout || 'hud').toLowerCase();
  const style = opt('style', process.env.CODEBUDDY_BEAUTIFY_STYLE || currentCfg.style || 'unicode').toLowerCase();

  if (!PRESET_NAMES.includes(preset)) {
    throw new Error(`未知预设 "${preset}"，可选：${PRESET_NAMES.join(' / ')}`);
  }
  if (!LAYOUT_NAMES.includes(layout)) {
    throw new Error(`未知布局 "${layout}"，可选：${LAYOUT_NAMES.join(' / ')}`);
  }
  if (!STYLE_NAMES.includes(style)) {
    throw new Error(`未知符号风格 "${style}"，可选：${STYLE_NAMES.join(' / ')}`);
  }

  const pkg = locatePackage();
  const version = readPackageVersion(pkg);
  const dist = distPath(pkg);
  const presetMeta = PRESETS[preset];
  const lines = [];
  lines.push(`codebuddy ${version}`);
  lines.push(`  package  ${pkg}`);
  lines.push(`  预设     ${presetMeta.label} (${preset}) · 布局=${layout} · 符号=${style}`);

  if (withTheme) {
    const before = inspect(dist, preset);
    if (!before.ok) {
      lines.push(`  主题     跳过：dist 结构不匹配（${before.reason}）`);
    } else if (before.patched && !force) {
      lines.push(`  主题     6/6 已应用 ${preset}（跳过，--force 可重打）`);
    } else if (dryRun) {
      lines.push(`  主题     将应用 ${preset} 全主题配色（当前 ${before.patchedCount || 0}/6，dry-run）`);
    } else {
      const r = applyTheme(dist, { preset, force });
      lines.push(`  主题     已应用 ${preset} 全主题配色${r.backup ? `（备份 ${r.backup}）` : ''}`);
    }
  }

  if (!dryRun) {
    setDisabledMarker(false);
    writeConfig({ enabled: true, preset, layout, style, withStatusline: withStatus });
  }
  lines.push(`  配置     ${dryRun ? '将写入' : '已写入'} ${configPath()}`);

  if (withStatus) {
    if (!fs.existsSync(statusbar)) throw new Error(`缺少 ${statusbar}`);
    const cmd = `"${process.execPath}" "${statusbar}"`;
    const settingsFile = settingsPath();
    if (!dryRun) {
      updateSettings((settings) => {
        // 不覆盖用户原有的 theme（保留 auto/light/dark 选择）与原生计数器偏好
        const prevSl = settings.statusLine && typeof settings.statusLine === 'object' ? settings.statusLine : {};
        settings.statusLine = { ...prevSl, type: 'command', command: cmd, padding: 0 };
        return settings;
      }, { backup: true });
    }
    lines.push(`  状态栏   ${dryRun ? '将写入' : '已写入'} ${settingsFile}`);
    lines.push(`           ${cmd}`);
  }

  lines.push('');
  lines.push('生效方式：新开一个 codebuddy 会话。Apple Terminal 会自动降级 256 色；真彩终端效果最佳。');
  lines.push(`切换配置：node "${path.join(here, 'configure.mjs')}" --preset qingci --layout hud --style nerd`);
  process.stdout.write(lines.join('\n') + '\n');
}

try {
  main();
} catch (err) {
  process.stderr.write(`安装失败：${err.message}\n`);
  process.exit(1);
}
