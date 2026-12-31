#!/usr/bin/env node
// SessionStart 钩子：确保 codebuddy 当前预设的主题补丁与 statusLine 路径在位。
// 已打补丁时静默退出；未打补丁或预设不一致时跑一次完整安装（按 beautify.json 预设）。
// 只输出一行结果，避免污染会话上下文。
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { locatePackage, distPath, readSettings, writeSettings } from '../lib/locate.mjs';
import { inspect } from '../lib/theme.mjs';
import { readConfig } from '../lib/config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

function main() {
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
    process.stdout.write(`[beautify] 跳过：dist 结构不匹配（${state.reason}）\n`);
    return;
  }
  if (state.patched) {
    // 补丁在位，但插件升级会换 cache 目录，statusLine 指过去就失效了，顺手校正。
    try {
      const settings = readSettings();
      const want = `"${process.execPath}" "${path.join(here, '..', 'lib', 'statusbar.cjs')}"`;
      if (!settings.statusLine || settings.statusLine.command !== want) {
        settings.statusLine = { type: 'command', command: want, padding: 0 };
        writeSettings(settings);
      }
    } catch {
      /* settings 读不了就算了 */
    }
    return;
  }
  try {
    execFileSync(process.execPath, [path.join(here, 'install.mjs'), '--preset', cfg.preset], {
      stdio: 'ignore',
      timeout: 25000,
    });
    process.stdout.write(`[beautify] 已应用 ${cfg.preset} 配色与 HUD 状态栏，重启 codebuddy 后生效\n`);
  } catch (err) {
    process.stdout.write(`[beautify] 安装失败：${err.message}\n`);
  }
}

main();
