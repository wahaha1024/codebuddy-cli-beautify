#!/usr/bin/env node
// 安装 Maple Mono NF CN 终端字体（移植自 oh-my-claude，适配 macOS / Linux / Windows，无 Orca 依赖）。
// 用法: node scripts/setup-font.mjs [--check] [--zip <path>]
// 环境变量:
//   MAPLE_FONT_URL             自定义下载链接（默认 v7.9 MapleMono-NF-CN.zip）
//   BEAUTIFY_FONT_WEIGHTS=all  安装全部字重（默认仅安装 Regular/Bold/Italic/BoldItalic）
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FAMILY = 'Maple Mono NF CN';
const FILE_PREFIX = 'MapleMono-NF-CN';
const CORE_WEIGHTS = ['Regular', 'Bold', 'Italic', 'BoldItalic'];
const ALL_WEIGHTS = process.env.BEAUTIFY_FONT_WEIGHTS === 'all';
const URL = process.env.MAPLE_FONT_URL
  || 'https://github.com/subframe7536/maple-font/releases/download/v7.9/MapleMono-NF-CN.zip';
const CHECK_ONLY = process.argv.includes('--check');
const zipIdx = process.argv.indexOf('--zip');
const ZIP_ARG = zipIdx >= 0 && process.argv[zipIdx + 1] ? process.argv[zipIdx + 1] : null;
const WIN = process.platform === 'win32';

const log = (m) => process.stdout.write(`[setup-font] ${m}\n`);
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { stdio: 'pipe', encoding: 'utf8', ...opts });

function fontInstalled() {
  if (WIN) {
    // 注册表写入键名与文件名均使用无空格前缀 MapleMono-NF-CN，同步兜底用户字体目录
    const reg = run('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', '/f', FILE_PREFIX]);
    if (reg.status === 0) return true;
    const winDir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts');
    return fs.existsSync(winDir) && fs.readdirSync(winDir).some((f) => f.startsWith(FILE_PREFIX));
  }
  if (process.platform === 'linux') {
    const r = run('fc-list', []);
    if (r.status === 0 && typeof r.stdout === 'string') {
      return r.stdout.includes(FAMILY) || r.stdout.includes(FILE_PREFIX);
    }
    const linuxDir = path.join(os.homedir(), '.local', 'share', 'fonts', 'maple-nf-cn');
    return fs.existsSync(linuxDir) && fs.readdirSync(linuxDir).some((f) => f.toLowerCase().endsWith('.ttf'));
  }
  const macDir = path.join(os.homedir(), 'Library', 'Fonts');
  return fs.existsSync(macDir) && fs.readdirSync(macDir).some((f) => f.startsWith(FILE_PREFIX));
}

function download(zipPath) {
  log(`正在下载 ${URL}`);
  // 直接依赖 curl 原生读取 HTTPS_PROXY/https_proxy/NO_PROXY，避免破坏代理白名单，并加上超时保护
  const r = run('curl', ['-fLo', zipPath, '--retry', '2', '--connect-timeout', '15', '--max-time', '180', URL]);
  if (r.status !== 0 || !fs.existsSync(zipPath)) {
    throw new Error(`curl 下载失败 (exit=${r.status})，可设置 MAPLE_FONT_URL 或使用 --zip <本地压缩包>`);
  }
  log(`已下载 ${zipPath} (${Math.round(fs.statSync(zipPath).size / 1048576)} MB)`);
}

function collectTtfFiles(dir) {
  const results = [];
  const walk = (cur) => {
    for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.isFile() && ent.name.toLowerCase().endsWith('.ttf')) results.push(full);
    }
  };
  walk(dir);
  return results;
}

function extract(zipPath, dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (WIN) {
    // 通过环境变量传参，杜绝路径中的特殊字符导致 PowerShell 命令注入
    const r = run('powershell', [
      '-NoProfile',
      '-Command',
      'Expand-Archive -LiteralPath $env:CB_ZIP_PATH -DestinationPath $env:CB_DEST_DIR -Force',
    ], {
      env: { ...process.env, CB_ZIP_PATH: zipPath, CB_DEST_DIR: dir },
    });
    if (r.status !== 0) throw new Error(`Expand-Archive 解压失败: ${r.stderr || r.status}`);
  } else {
    const r = run('unzip', ['-oq', zipPath, '-d', dir]);
    if (r.status !== 0) throw new Error(`unzip 解压失败: ${r.stderr || r.status}`);
  }
  const allTtf = collectTtfFiles(dir);
  if (ALL_WEIGHTS) return allTtf;
  const core = allTtf.filter((full) => {
    const base = path.basename(full).replace(/\.ttf$/i, '');
    return CORE_WEIGHTS.some((w) => base.endsWith('-' + w) || base === w);
  });
  return core.length ? core : allTtf;
}

function installFonts(files) {
  if (!files.length) throw new Error('压缩包里未找到任何 .ttf 字体文件');
  if (WIN) {
    const dest = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts');
    fs.mkdirSync(dest, { recursive: true });
    for (const full of files) {
      const f = path.basename(full);
      const target = path.join(dest, f);
      fs.copyFileSync(full, target);
      const regName = f.replace(/\.ttf$/i, '') + ' (TrueType)';
      run('reg', ['add', 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', '/v', regName, '/t', 'REG_SZ', '/d', target, '/f']);
    }
    log(`已安装 ${files.length} 个字重到 ${dest}`);
    return;
  }
  const dest = process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Fonts')
    : path.join(os.homedir(), '.local', 'share', 'fonts', 'maple-nf-cn');
  fs.mkdirSync(dest, { recursive: true });
  for (const full of files) {
    fs.copyFileSync(full, path.join(dest, path.basename(full)));
  }
  if (process.platform === 'linux') {
    run('fc-cache', ['-f', dest]);
  }
  log(`已安装 ${files.length} 个字重到 ${dest}`);
}

function main() {
  const installed = fontInstalled();
  if (CHECK_ONLY) {
    log(`${FAMILY}: ${installed ? '已安装 ✓' : '未安装 ✗'}`);
    process.exit(installed ? 0 : 1);
  }
  if (installed) {
    log(`${FAMILY} 已安装，跳过下载。如需配合 Nerd Font 图标，运行：configure.mjs --style nerd`);
    return;
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codebuddy-beautify-font-'));
  try {
    const zipPath = ZIP_ARG || path.join(tmp, 'MapleMono-NF-CN.zip');
    if (!ZIP_ARG) download(zipPath);
    const files = extract(zipPath, path.join(tmp, 'unzipped'));
    installFonts(files);
    log('安装完成。请在终端字体设置中选择 "Maple Mono NF CN"，并运行 configure.mjs --style nerd 启用 Nerd Font 图标。');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`[setup-font] 失败：${err.message}\n`);
  process.exit(1);
}
