// 定位 codebuddy 的安装目录（含 dist/codebuddy.js 的包根）以及 JSONC 安全的 settings.json 原子读写。
// 解析顺序：显式 CODEBUDDY_HOME → which/where codebuddy（实际运行副本）→ npm root -g → 平台已知路径。
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

export const PKG_NAME = '@tencent-ai/codebuddy-code';

function tryExec(cmd, args, opts = {}) {
  try {
    return execFileSync(cmd, args, {
      encoding: 'utf8',
      timeout: 8000,
      stdio: ['ignore', 'pipe', 'ignore'],
      ...opts,
    })
      .split(/\r?\n/)[0]
      .trim();
  } catch {
    return '';
  }
}

function isPkgRoot(dir) {
  try {
    const pj = path.join(dir, 'package.json');
    const dist = path.join(dir, 'dist', 'codebuddy.js');
    if (!fs.existsSync(pj) || !fs.existsSync(dist)) return false;
    const meta = JSON.parse(fs.readFileSync(pj, 'utf8'));
    return meta.name === PKG_NAME;
  } catch {
    return false;
  }
}

function candidates() {
  const out = [];
  if (process.env.CODEBUDDY_HOME) {
    // 兼容用户直接传包根或传 node_modules 上级目录
    out.push(process.env.CODEBUDDY_HOME);
    out.push(path.join(process.env.CODEBUDDY_HOME, 'node_modules', PKG_NAME));
  }

  // 优先解析当前 PATH 中实际运行的 codebuddy 副本
  const isWin = process.platform === 'win32';
  const which = tryExec(isWin ? 'where' : 'which', ['codebuddy']);
  if (which) {
    let dir = path.dirname(which);
    for (let i = 0; i < 6; i++) {
      out.push(dir);
      out.push(path.join(dir, PKG_NAME));
      out.push(path.join(dir, 'node_modules', PKG_NAME));
      dir = path.dirname(dir);
    }
    try {
      const real = fs.realpathSync(which);
      let d = path.dirname(real);
      for (let i = 0; i < 6; i++) {
        out.push(d);
        out.push(path.join(d, PKG_NAME));
        out.push(path.join(d, 'node_modules', PKG_NAME));
        d = path.dirname(d);
      }
    } catch { /* 忽略 */ }
  }

  // Windows Node 18.20+/20.12+ 执行 .cmd 必须带 shell: true，否则抛 EINVAL
  const npmRoot = tryExec(isWin ? 'npm.cmd' : 'npm', ['root', '-g'], isWin ? { shell: true } : {});
  if (npmRoot) out.push(path.join(npmRoot, PKG_NAME));

  const home = os.homedir();
  if (isWin) {
    out.push(path.join(home, 'AppData', 'Roaming', 'npm', 'node_modules', PKG_NAME));
    out.push(path.join(home, 'AppData', 'Local', 'npm', 'node_modules', PKG_NAME));
  } else {
    out.push(path.join(home, '.local', 'node', 'lib', 'node_modules', PKG_NAME));
    out.push(path.join(home, '.npm-global', 'lib', 'node_modules', PKG_NAME));
    out.push(path.join(home, '.local', 'lib', 'node_modules', PKG_NAME));
    out.push('/opt/homebrew/lib/node_modules/' + PKG_NAME);
    out.push('/usr/local/lib/node_modules/' + PKG_NAME);
    out.push('/usr/lib/node_modules/' + PKG_NAME);
    for (const base of ['/www/server/nodejs', '/www/server/node']) {
      let entries = [];
      try { entries = fs.readdirSync(base); } catch { continue; }
      for (const v of entries) out.push(path.join(base, v, 'lib', 'node_modules', PKG_NAME));
    }
  }
  return [...new Set(out)];
}

export function locatePackage() {
  for (const dir of candidates()) {
    if (isPkgRoot(dir)) return dir;
  }
  throw new Error(`找不到 ${PKG_NAME}。设置 CODEBUDDY_HOME 指向包根或其 node_modules 的上级目录后重试。`);
}

export function readPackageVersion(pkgRoot) {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf8'));
    return typeof meta.version === 'string' && meta.version ? meta.version : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function distPath(pkgRoot) {
  return path.join(pkgRoot, 'dist', 'codebuddy.js');
}

export function codebuddyDir() {
  return process.env.CODEBUDDY_CONFIG_DIR || path.join(os.homedir(), '.codebuddy');
}

export function settingsPath() {
  return path.join(codebuddyDir(), 'settings.json');
}

// 剥离 JSONC 注释（//、/* */）与尾逗号，不破坏字符串字面量
export function stripJsonc(text) {
  const src = String(text || '').replace(/^\uFEFF/, '');
  let out = '';
  let inStr = false;
  let esc = false;
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    if (inStr) {
      out += c;
      if (esc) { esc = false; }
      else if (c === '\\') { esc = true; }
      else if (c === '"') { inStr = false; }
      i++;
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
      i++;
      continue;
    }
    if (c === '/' && next === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  // 去掉对象/数组闭合前的尾逗号（仅在字符串外）
  let cleaned = '';
  inStr = false;
  esc = false;
  for (let j = 0; j < out.length; j++) {
    const c = out[j];
    if (inStr) {
      cleaned += c;
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') {
      inStr = true;
      cleaned += c;
      continue;
    }
    if (c === ',') {
      let k = j + 1;
      while (k < out.length && /\s/.test(out[k])) k++;
      if (out[k] === '}' || out[k] === ']') continue;
    }
    cleaned += c;
  }
  return cleaned;
}

export function parseJsonc(text) {
  const cleaned = stripJsonc(text).trim();
  if (!cleaned) return {};
  const val = JSON.parse(cleaned);
  if (!val || typeof val !== 'object' || Array.isArray(val)) {
    throw new Error('settings.json 根节点必须是 JSON 对象');
  }
  return val;
}

// 仅在 ENOENT 时返回 {}；文件损坏/不可读/语法错误一律抛错，防止静默清空用户配置
export function readSettings() {
  const p = settingsPath();
  let raw;
  try {
    raw = fs.readFileSync(p, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') return {};
    throw new Error(`无法读取 ${p}：${err.message}`);
  }
  try {
    return parseJsonc(raw);
  } catch (err) {
    throw new Error(`解析 ${p} 失败（已中止写入以保护配置）：${err.message}`);
  }
}

export function withFileLock(targetFile, fn, { timeoutMs = 5000, staleMs = 30000 } = {}) {
  const lockFile = targetFile + '.beautify-lock';
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  let fd = null;
  while (fd === null) {
    try {
      fd = fs.openSync(lockFile, 'wx');
      fs.writeSync(fd, `${process.pid}\n${Date.now()}\n`);
    } catch (err) {
      if (!err || err.code !== 'EEXIST') throw err;
      try {
        const st = fs.statSync(lockFile);
        if (Date.now() - st.mtimeMs > staleMs) {
          fs.rmSync(lockFile, { force: true });
          continue;
        }
      } catch { /* 锁刚被释放 */ }
      if (Date.now() >= deadline) {
        throw new Error(`获取文件锁超时：${lockFile}`);
      }
      // 短暂退避
      const buf = new Int32Array(new SharedArrayBuffer(4));
      Atomics.wait(buf, 0, 0, 40);
    }
  }
  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
    try { fs.rmSync(lockFile, { force: true }); } catch { /* ignore */ }
  }
}

export function writeSettings(obj) {
  const p = settingsPath();
  const dir = path.dirname(p);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.settings.json.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n');
  try {
    fs.renameSync(tmp, p);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
  return p;
}

// 锁内 fresh-read → 备份（可选）→ mutator 修改 → 原子写入
export function updateSettings(mutator, { backup = true } = {}) {
  const p = settingsPath();
  return withFileLock(p, () => {
    const current = readSettings();
    const next = mutator(structuredClone(current));
    if (next === null || next === undefined) return { changed: false, path: p, settings: current };
    if (backup && fs.existsSync(p)) {
      const bak = p + '.bak-beautify';
      try {
        fs.copyFileSync(p, bak, fs.constants.COPYFILE_EXCL);
      } catch (err) {
        if (!err || err.code !== 'EEXIST') throw err;
      }
    }
    writeSettings(next);
    return { changed: true, path: p, settings: next };
  });
}

// 判断 statusLine.command 是否指向本插件的 statusbar.cjs（R5：兼容任意自定义目录名与历史 cache 路径）
export function isOwnStatusLine(command, pluginRoot = null) {
  if (typeof command !== 'string' || !command.trim()) return false;
  const norm = command.replace(/\\/g, '/').toLowerCase();
  if (!norm.includes('statusbar.cjs')) return false;
  if (norm.includes('codebuddy-beautify') || norm.includes('codebuddy-cli-beautify')) return true;
  if (pluginRoot) {
    const rootNorm = path.resolve(pluginRoot).replace(/\\/g, '/').toLowerCase();
    if (norm.includes(rootNorm)) return true;
  }
  return false;
}
