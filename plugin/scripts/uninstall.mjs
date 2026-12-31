#!/usr/bin/env node
// 卸载：还原 dist/codebuddy.js 并撤销 settings 里的状态栏配置；--purge 可同时删除 beautify.json。
// 用法: node scripts/uninstall.mjs [--dry-run] [--keep-statusline] [--purge]
import fs from 'node:fs';
import { locatePackage, distPath, settingsPath, readSettings, writeSettings } from '../lib/locate.mjs';
import { revertTheme, inspect } from '../lib/theme.mjs';
import { configPath } from '../lib/config.mjs';

const argv = process.argv.slice(2);
const dryRun = argv.includes('--dry-run');
const keepStatus = argv.includes('--keep-statusline');
const purge = argv.includes('--purge');

function main() {
  const pkg = locatePackage();
  const dist = distPath(pkg);
  const out = [];

  const info = inspect(dist);
  if (info.ok && info.hasBackup) {
    if (dryRun) {
      out.push('主题     将还原 dist/codebuddy.js（dry-run）');
    } else {
      revertTheme(dist);
      out.push('主题     已还原 dist/codebuddy.js');
    }
  } else {
    out.push(info.ok && info.patched
      ? '主题     已打补丁但没有备份，无法还原'
      : '主题     无需还原');
  }

  if (!keepStatus) {
    const file = settingsPath();
    const backup = file + '.bak-beautify';
    const settings = readSettings();
    let original = null;
    try { original = JSON.parse(fs.readFileSync(backup, 'utf8')); } catch { original = null; }

    if (original && original.statusLine) settings.statusLine = original.statusLine;
    else delete settings.statusLine;
    if (original && original.theme) settings.theme = original.theme;
    if (original) {
      for (const k of ['showTokensCounter', 'showContextUsage', 'showTurnDuration']) {
        if (original[k] === undefined) delete settings[k];
        else settings[k] = original[k];
      }
    }
    if (!dryRun) writeSettings(settings);
    out.push(`状态栏   ${dryRun ? '将撤销' : '已撤销'} ${file}`);
  }

  if (purge) {
    const cfgFile = configPath();
    if (fs.existsSync(cfgFile)) {
      if (!dryRun) fs.rmSync(cfgFile, { force: true });
      out.push(`配置     ${dryRun ? '将删除' : '已删除'} ${cfgFile}`);
    } else {
      out.push(`配置     无需删除（${cfgFile} 不存在）`);
    }
  }

  process.stdout.write(out.join('\n') + '\n');
}

try {
  main();
} catch (err) {
  process.stderr.write(`卸载失败：${err.message}\n`);
  process.exit(1);
}
