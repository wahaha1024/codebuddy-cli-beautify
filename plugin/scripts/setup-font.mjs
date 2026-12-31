#!/usr/bin/env node
// 安装 Maple Mono NF CN 终端字体（移植自 oh-my-claude，适配 macOS / Linux / Windows，无 Orca 依赖）。
// 用法: node scripts/setup-font.mjs [--check] [--zip <path>]
// 环境变量:
//   MAPLE_FONT_URL   自定义下载链接（默认 v7.9 MapleMono-NF-CN.zip）
//   BEAUTIFY_FONT_WEIGHTS=all  安装全部字重（默认仅安装 Regular/Bold/Italic/BoldItalic）
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const FAMILY = 'Maple Mono NF CN';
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
    const reg = run('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts', '/f', FAMILY]);
    return reg.status === 0;
  }
  if (process.platform === 'linux' && run('fc-list', [], { shell: true }).status === 0) {
    return run('fc-list', [], { shell: true }).stdout.includes(FAMILY);
  }
  const macDir = path.join(os.homedir(), 'Library', 'Fonts');
  return fs.existsSync(macDir) && fs.readdirSync(macDir).some((f) => f.startsWith('MapleMono-NF-CN'));
}

function download(zipPath) {
  log(`正在下载 ${URL}`);
  const proxied = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
  const args = ['-fLo', zipPath, '--retry', '2'];
  if (proxied) args.unshift('-x', proxied.replace(/^https?:\/\//, ''));
  const r = run('curl', [...args, URL]);
  if (r.status !== 0 || !fs.existsSync(zipPath)) {
    throw new Error(`curl 下载失败 (exit=${r.status})，可设置 MAPLE_FONT_URL 或使用 --zip <本地压缩包>`);
  }
  log(`已下载 ${zipPath} (${Math.round(fs.statSync(zipPath).size / 1048576)} MB)`);
}

function extract(zipPath, dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (WIN) {
    const p = dir.replace(/\//g, '\\');
    const r = run('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath "${zipPath}" -DestinationPath "${p}" -Force`]);
    if (r.status !== 0) throw new Error('Expand-Archive 解压失败');
  } else {
    const r = run('unzip', ['-oq', zipPath, '-d', dir]);
    if (r.status !== 0) throw new Error('unzip 解压失败');
  }
  return fs.readdirSync(dir)
    .filter((f) => f.toLowerCase().endsWith('.ttf'))
    .filter((f) => ALL_WEIGHTS || CORE_WEIGHTS.includes(f.replace(/^MapleMono-NF-CN-/, '').replace(/\.ttf$/i, '')));
}

function installFonts(dir, files) {
  if (!files.length) throw new Error('压缩包里未找到 MapleMono-NF-CN*.ttf');
  if (WIN) {
    const dest = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'Microsoft', 'Windows', 'Fonts');
    fs.mkdirSync(dest, { recursive: true });
    for (const f of files) {
      const target = path.join(dest, f);
      fs.copyFileSync(path.join(dir, f), target);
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
  for (const f of files) {
    fs.copyFileSync(path.join(dir, f), path.join(dest, f));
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
    installFonts(path.join(tmp, 'unzipped'), files);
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
