#!/usr/bin/env node
// 卸载：原子还原 dist/codebuddy.js、撤销本插件写入的 statusLine、写入停用标记防止 SessionStart 自动重装。
// 用法: node scripts/uninstall.mjs [--dry-run] [--keep-statusline] [--purge]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  locatePackage,
  distPath,
  settingsPath,
  parseJsonc,
  updateSettings,
  isOwnStatusLine,
} from '../lib/locate.mjs';
import { revertTheme, inspect } from '../lib/theme.mjs';
import { configPath, writeConfig, setDisabledMarker } from '../lib/config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, '..');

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
      out.push(`主题     将还原 dist/codebuddy.js（备份 ${info.backup}，dry-run）`);
    } else {
      revertTheme(dist, { removeBackup: true });
      out.push('主题     已还原 dist/codebuddy.js 并清理备份');
    }
  } else {
    out.push(info.ok && info.patched
      ? '主题     已打补丁但没有同版本备份，无法还原（可重装 @tencent-ai/codebuddy-code 恢复）'
      : '主题     无需还原');
  }

  if (!keepStatus) {
    const file = settingsPath();
    const backup = file + '.bak-beautify';
    let original = null;
    try { original = parseJsonc(fs.readFileSync(backup, 'utf8')); } catch { original = null; }

    if (dryRun) {
      out.push(`状态栏   将撤销 ${file} 中的插件 statusLine（dry-run）`);
    } else {
      updateSettings((settings) => {
        // 仅在当前 statusLine 属于本插件时才撤销，且不覆盖用户后续修改过的 theme 等无关字段
        if (original && original.statusLine && !isOwnStatusLine(original.statusLine.command, pluginRoot)) {
          settings.statusLine = original.statusLine;
        } else if (!settings.statusLine || isOwnStatusLine(settings.statusLine.command, pluginRoot)) {
          delete settings.statusLine;
        }
        return settings;
      }, { backup: false });
      try { fs.rmSync(backup, { force: true }); } catch { /* ignore */ }
      out.push(`状态栏   已撤销 ${file}`);
    }
  }

  if (!dryRun) {
    // 写入停用标记，确保 SessionStart hook ensure.mjs 不会在下一次会话静默重装
    setDisabledMarker(true);
  }

  if (purge) {
    const cfgFile = configPath();
    if (fs.existsSync(cfgFile)) {
      if (!dryRun) fs.rmSync(cfgFile, { force: true });
      out.push(`配置     ${dryRun ? '将删除' : '已删除'} ${cfgFile}`);
    } else {
      out.push(`配置     无需删除（${cfgFile} 不存在）`);
    }
  } else if (!dryRun) {
    writeConfig({ enabled: false });
  }

  out.push('提示     已禁用 SessionStart 自动重装；如需彻底移除插件请执行 codebuddy plugin uninstall codebuddy-cli-beautify@codebuddy-beautify');
  process.stdout.write(out.join('\n') + '\n');
}

try {
  main();
} catch (err) {
  process.stderr.write(`卸载失败：${err.message}\n`);
  process.exit(1);
}
