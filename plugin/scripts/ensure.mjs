#!/usr/bin/env node
// SessionStart 钩子：确保 codebuddy 当前预设的主题补丁与本插件 statusLine 路径在位。
// - 已卸载/停用时静默退出，绝不自动重装；
// - 仅校正本插件旧版本缓存的 statusLine 路径，绝不劫持用户自定义 statusLine；
// - 仅在需要提示用户时输出 JSON { suppressOutput: true, systemMessage }，避免污染模型上下文。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  locatePackage,
  distPath,
  updateSettings,
  isOwnStatusLine,
} from '../lib/locate.mjs';
import { inspect } from '../lib/theme.mjs';
import { readConfig, isAutoEnsureDisabled } from '../lib/config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(here, '..');

function notifyUser(message) {
  process.stdout.write(JSON.stringify({ suppressOutput: true, systemMessage: message }) + '\n');
}

function main() {
  if (isAutoEnsureDisabled()) return;

  let pkg;
  try {
    pkg = locatePackage();
  } catch {
    return; // 没装 codebuddy，静默跳过
  }
  const cfg = readConfig();
  const dist = distPath(pkg);
  const state = inspect(dist, cfg.preset);
  if (!state.ok) {
    notifyUser(`[beautify] 跳过：dist 结构不匹配（${state.reason}）`);
    return;
  }

  if (state.patched) {
    // 补丁在位：仅当现有 statusLine 明确属于本插件且指向旧 cache 目录时才校正，避免误伤自定义 statusLine 或 --no-statusline
    try {
      const want = `"${process.execPath}" "${path.join(here, '..', 'lib', 'statusbar.cjs')}"`;
      updateSettings((settings) => {
        const curCmd = settings.statusLine && settings.statusLine.command;
        if (!isOwnStatusLine(curCmd, pluginRoot) || curCmd === want) return null;
        settings.statusLine = { ...settings.statusLine, type: 'command', command: want };
        return settings;
      }, { backup: true });
    } catch (err) {
      notifyUser(`[beautify] 跳过校正 statusLine：${err.message}`);
    }
    return;
  }

  try {
    const args = [path.join(here, 'install.mjs'), '--preset', cfg.preset];
    if (cfg.withStatusline === false) args.push('--no-statusline');
    execFileSync(process.execPath, args, {
      stdio: ['ignore', 'ignore', 'pipe'],
      encoding: 'utf8',
      timeout: 25000,
    });
    notifyUser(`[beautify] 已应用 ${cfg.preset} 配色与 HUD 状态栏，重启 codebuddy 后生效`);
  } catch (err) {
    const detail = (err && err.stderr ? String(err.stderr).trim() : '') || (err && err.message) || '未知错误';
    notifyUser(`[beautify] 自动安装失败：${detail.split(/\r?\n/)[0]}`);
  }
}

main();
