// 多预设调色板（obsidian / qingci / warm / night-blue）→ codebuddy 6 个内置主题补丁/还原。
// v2.1: 按版本隔离备份 + 排他文件锁 + 单次拼接替换 + node --check 语法校验 + 原子 rename 写回。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { codebuddyDir, withFileLock } from './locate.mjs';

const require = createRequire(import.meta.url);
const {
  PRESETS,
  PRESET_NAMES,
  resolvePreset,
  OBSIDIAN_DARK,
  OBSIDIAN_DARK_CB,
  OBSIDIAN_LIGHT: OBSIDIAN_LIGHT_BASE,
  OBSIDIAN_LIGHT_CB,
} = require('./palettes.cjs');

export { PRESETS, PRESET_NAMES, resolvePreset };

// 向后兼容 v1.x 导出
export const OBSIDIAN = OBSIDIAN_DARK;
export const OBSIDIAN_DARK_COLORBLIND = OBSIDIAN_DARK_CB;
export const OBSIDIAN_LIGHT = OBSIDIAN_LIGHT_BASE;
export const OBSIDIAN_LIGHT_COLORBLIND = OBSIDIAN_LIGHT_CB;
export const MARK = PRESETS.obsidian.marks.dark;
export const MARKS = PRESETS.obsidian.marks;

// 结构性颜色（非色相）按明暗分组，避免亮色下沿用深底数值。
const BASE = {
  dark: {
    secondary: '#9da6ca', rowBackground: '#1a1816', border: '#656b83',
    disabled: 'gray', diffAddedDimmed: '#23291f', diffRemovedDimmed: '#241c1a',
    selection: '#2a263f', hint: 'gray', lineNumber: 'gray',
    text: '', primary: '', background: '',
  },
  light: {
    secondary: '#4b5563', rowBackground: '#eef0f6', border: '#a9b1c3',
    disabled: '#8b949e', diffAddedDimmed: '#d8efdb', diffRemovedDimmed: '#f7dcd8',
    selection: '#e6ddff', hint: '#6b7280', lineNumber: '#6b7280',
    text: '#1f2328', primary: '#1f2328', background: '',
  },
};

export function buildTheme(p, mode = 'dark') {
  const b = BASE[mode];
  const info = p.info || (mode === 'light' ? p.accent : p.ansi[4]);
  return {
    brand: p.accent,
    primary: b.primary,
    text: b.text,
    secondary: b.secondary,
    textSecondary: b.secondary,
    success: p.success,
    error: p.error,
    warning: p.warning,
    info,
    background: b.background,
    rowBackground: p.userMessageBg || b.rowBackground,
    border: p.borderAccent || b.border,
    disabled: b.disabled,
    diff: {
      added: p.toolSuccessBg,
      removed: p.toolErrorBg,
      addedDimmed: b.diffAddedDimmed,
      removedDimmed: b.diffRemovedDimmed,
      addedWord: p.success,
      removedWord: p.error,
    },
    gradient: {
      logo: [p.logo, p.logoGlow],
      highlight: [p.accent, p.warning, p.mdLink, p.text, p.syntaxVariable],
    },
    logo: { edge: p.logo, highlight: p.logoGlow, outline: p.logo, eye: p.logo, body: p.logo },
    thinking: p.accent,
    debug: info,
    planMode: p.ansi[6],
    bashMode: p.ansi[5],
    bashLocalMode: p.ansi[14],
    delegateMode: p.warning,
    toolName: info,
    toolResult: mode === 'light' ? p.text : '',
    toolArg: p.ansi[6],
    codeKeyword: p.syntaxKeyword,
    codeString: p.syntaxString,
    codeComment: p.syntaxComment,
    codeNumber: p.syntaxNumber,
    prompt: p.accent,
    cursor: '',
    selection: p.selectedBg || b.selection,
    link: p.mdLink,
    hint: b.hint,
    spinner: p.accent,
    progressBar: p.accent,
    badge: info,
    counter: mode === 'light' ? p.text : '',
    notificationInfo: info,
    notificationWarning: p.warning,
    notificationError: p.error,
    notificationSuccess: p.success,
    agentName: info,
    agentBorder: p.border || b.border,
    permissionAllow: p.success,
    permissionDeny: p.error,
    permissionAsk: p.warning,
    filePath: p.mdLink,
    lineNumber: b.lineNumber,
  };
}

export const buildDarkTheme = (p = OBSIDIAN_DARK) => buildTheme(p, 'dark');

export function specsForPreset(presetName = 'obsidian') {
  const preset = resolvePreset(presetName);
  return [
    { name: 'dark', mode: 'dark', palette: preset.dark, edge: preset.dark.logo.toLowerCase() },
    { name: 'dark-ansi', mode: 'dark', palette: preset.dark, edge: preset.dark.logo.toLowerCase() },
    { name: 'dark-colorblind', mode: 'dark', palette: preset.darkColorblind, edge: preset.darkColorblind.logo.toLowerCase() },
    { name: 'light', mode: 'light', palette: preset.light, edge: preset.light.logo.toLowerCase() },
    { name: 'light-ansi', mode: 'light', palette: preset.light, edge: preset.light.logo.toLowerCase() },
    { name: 'light-colorblind', mode: 'light', palette: preset.lightColorblind, edge: preset.lightColorblind.logo.toLowerCase() },
  ];
}

export const THEME_SPECS = specsForPreset('obsidian');

// 从 dist/codebuddy.js 推导其所属包的版本号（用于版本隔离备份，杜绝跨版本回灌旧 bundle）
export function distVersion(distFile) {
  try {
    const pkgJson = path.resolve(path.dirname(distFile), '..', 'package.json');
    if (fs.existsSync(pkgJson)) {
      const meta = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
      if (meta && typeof meta.version === 'string' && meta.version.trim()) {
        return meta.version.trim().replace(/[^A-Za-z0-9._-]/g, '_');
      }
    }
  } catch { /* fallback */ }
  return null;
}

export function backupPath(distFile) {
  const ver = distVersion(distFile);
  if (ver) {
    const key = crypto.createHash('md5').update(path.resolve(distFile)).digest('hex').slice(0, 8);
    return path.join(codebuddyDir(), 'beautify-backups', `${ver}-${key}`, 'codebuddy.js');
  }
  const own = distFile + '.orig-beautify';
  if (fs.existsSync(own)) return own;
  const legacy = distFile + '.orig-obsidian';
  return fs.existsSync(legacy) ? legacy : own;
}

function legacyBackupPaths(distFile) {
  return [distFile + '.orig-beautify', distFile + '.orig-obsidian'];
}

function resolveValidBackup(distFile) {
  const primary = backupPath(distFile);
  if (fs.existsSync(primary)) {
    const metaFile = primary + '.meta.json';
    const ver = distVersion(distFile);
    if (ver && fs.existsSync(metaFile)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
        if (meta.version && meta.version !== ver) return null;
      } catch { /* ignore */ }
    }
    return primary;
  }
  // 无版本目录时（如单测合成文件）或尚未迁移旧备份时，仅在未发现跨版本冲突且旧备份本身未打补丁时允许使用
  const ver = distVersion(distFile);
  if (!ver) {
    for (const lp of legacyBackupPaths(distFile)) {
      if (fs.existsSync(lp)) return lp;
    }
  }
  return null;
}

// 在源码里定位 {name:"X",colors:{...}} 中 colors 对象的起止下标（括号配对，忽略字符串）。
function colorsSpan(src, name) {
  const key = '{name:"' + name + '",colors:{';
  const i = src.indexOf(key);
  if (i < 0) return null;
  const start = i + key.length - 1;
  let depth = 0, inStr = false, quote = '', esc = false;
  for (let j = start; j < src.length; j++) {
    const c = src[j];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (c === '\\') { esc = true; continue; }
      if (c === quote) inStr = false;
      continue;
    }
    if (c === '"' || c === "'") { inStr = true; quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return { start, end: j + 1 };
    }
  }
  return null;
}

// 用正则提取 logo.edge 色值，不依赖 JSON 序列化键序
const LOGO_EDGE_RE = /"?logo"?\s*:\s*\{[^}]*?"?edge"?\s*:\s*"(#[0-9a-fA-F]{6})"/;
function detectSlotPreset(slice, mode) {
  const m = LOGO_EDGE_RE.exec(slice);
  if (!m) return null;
  const edge = m[1].toLowerCase();
  for (const name of PRESET_NAMES) {
    const p = PRESETS[name];
    const expected = (mode === 'light' ? p.light.logo : p.dark.logo).toLowerCase();
    if (edge === expected) return name;
  }
  return null;
}

export function inspect(distFile, expectedPreset = null) {
  let src;
  try {
    src = fs.readFileSync(distFile, 'utf8');
  } catch {
    return { ok: false, reason: 'missing', distFile, patched: false, preset: null, themes: {} };
  }
  const specs = specsForPreset(expectedPreset || 'obsidian');
  const themes = {};
  const slotPresets = {};
  let anchored = 0;

  for (const spec of specs) {
    const span = colorsSpan(src, spec.name);
    if (!span) {
      themes[spec.name] = false;
      slotPresets[spec.name] = null;
      continue;
    }
    anchored++;
    const slice = src.slice(span.start, span.end);
    const detected = detectSlotPreset(slice, spec.mode);
    slotPresets[spec.name] = detected;
    themes[spec.name] = expectedPreset ? detected === expectedPreset : Boolean(detected);
  }

  if (anchored === 0) {
    return { ok: false, reason: 'anchor-missing', distFile, patched: false, preset: null, themes };
  }

  const foundPresets = [...new Set(Object.values(slotPresets).filter(Boolean))];
  const detectedPreset = foundPresets.length === 1 && Object.values(slotPresets).every(Boolean)
    ? foundPresets[0]
    : (foundPresets.length > 0 ? 'mixed' : null);

  const patched = specs.every((s) => themes[s.name]);
  const validBackup = resolveValidBackup(distFile);
  const backup = validBackup || backupPath(distFile);
  return {
    ok: true,
    patched,
    preset: detectedPreset,
    themes,
    slotPresets,
    distFile,
    version: distVersion(distFile),
    backup,
    hasBackup: Boolean(validBackup),
    patchedCount: specs.filter((s) => themes[s.name]).length,
    total: specs.length,
  };
}

function atomicWriteDist(distFile, content) {
  const dir = path.dirname(distFile);
  const ext = path.extname(distFile) || '.js';
  const base = path.basename(distFile, ext);
  const tmp = path.join(dir, `.${base}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}${ext}`);
  fs.writeFileSync(tmp, content);
  try {
    // 校验生成的 JS 语法无误，避免损坏主程序（保留原扩展名以便 node --check 识别模块格式）
    execFileSync(process.execPath, ['--check', tmp], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 20000 });
    fs.renameSync(tmp, distFile);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw new Error(`补丁语法自检或原子替换失败：${err.stderr ? String(err.stderr).trim() : err.message}`);
  }
}

function atomicCopyFile(srcFile, dstFile) {
  const dir = path.dirname(dstFile);
  const tmp = path.join(dir, `.${path.basename(dstFile)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`);
  fs.copyFileSync(srcFile, tmp);
  try {
    fs.renameSync(tmp, dstFile);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

function ensureUnpatchedBackup(distFile, srcInfo) {
  const target = backupPath(distFile);
  if (fs.existsSync(target)) return target;
  // 若当前 dist 已打过补丁，绝不能把补丁版保存成原版备份（防并发污染）
  if (srcInfo.preset) return null;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    fs.copyFileSync(distFile, target, fs.constants.COPYFILE_EXCL);
    const ver = distVersion(distFile);
    if (ver) {
      fs.writeFileSync(target + '.meta.json', JSON.stringify({
        version: ver,
        distFile: path.resolve(distFile),
        createdAt: new Date().toISOString(),
      }, null, 2) + '\n');
    }
  } catch (err) {
    if (!err || err.code !== 'EEXIST') throw err;
  }
  return target;
}

// 单次拼接替换所有 span，避免循环中重复复制 38MB 字符串
function replaceSpans(src, replacements) {
  const sorted = [...replacements].sort((a, b) => a.start - b.start);
  const chunks = [];
  let cursor = 0;
  for (const r of sorted) {
    if (r.start < cursor) throw new Error(`主题锚点重叠：${r.name}`);
    chunks.push(src.slice(cursor, r.start), r.body);
    cursor = r.end;
  }
  chunks.push(src.slice(cursor));
  return chunks.join('');
}

export function applyTheme(distFile, { preset = 'obsidian', force = false } = {}) {
  const targetPreset = resolvePreset(preset).name;
  return withFileLock(distFile, () => {
    const info = inspect(distFile, targetPreset);
    if (!info.ok) throw new Error(`dist 结构不匹配（${info.reason}）：${distFile}`);

    const specs = specsForPreset(targetPreset);
    const validBackup = resolveValidBackup(distFile);
    const switchingPreset = Boolean(info.preset && info.preset !== targetPreset);

    let src;
    if (force || switchingPreset) {
      if (validBackup) {
        src = fs.readFileSync(validBackup, 'utf8');
      } else if (force) {
        // 如果没有同版本备份，只要当前 dist 锚点完整且是未污染或可覆盖结构，允许直接基于当前 dist 重打；否则拒绝
        src = fs.readFileSync(distFile, 'utf8');
      } else {
        src = fs.readFileSync(distFile, 'utf8');
      }
    } else {
      src = fs.readFileSync(distFile, 'utf8');
    }

    const missing = specs.filter((s) => force || switchingPreset || !info.themes[s.name]);
    if (!missing.length) {
      return { changed: false, reason: 'already-applied', preset: targetPreset, backup: validBackup || info.backup };
    }

    // 仅当当前 dist 还是纯净原版时创建排他备份
    const createdBackup = validBackup || ensureUnpatchedBackup(distFile, info);

    const replacements = [];
    for (const spec of missing) {
      const span = colorsSpan(src, spec.name);
      if (!span) throw new Error(`主题锚点缺失：${spec.name}`);
      const body = JSON.stringify(buildTheme(spec.palette, spec.mode));
      const parsed = JSON.parse(body);
      if (!parsed.logo || String(parsed.logo.edge || '').toLowerCase() !== spec.edge) {
        throw new Error(`补丁自检失败：${spec.name} 主色缺失`);
      }
      replacements.push({ name: spec.name, start: span.start, end: span.end, body });
    }

    const nextSrc = replaceSpans(src, replacements);
    atomicWriteDist(distFile, nextSrc);
    return {
      changed: true,
      preset: targetPreset,
      backup: createdBackup,
      patched: missing.map((s) => s.name),
    };
  });
}

export function revertTheme(distFile, { removeBackup = false } = {}) {
  return withFileLock(distFile, () => {
    const validBackup = resolveValidBackup(distFile);
    if (!validBackup) return { changed: false, reason: 'no-backup' };
    atomicCopyFile(validBackup, distFile);
    if (removeBackup) {
      try { fs.rmSync(validBackup, { force: true }); } catch { /* ignore */ }
      try { fs.rmSync(validBackup + '.meta.json', { force: true }); } catch { /* ignore */ }
      // 同步清理可能残留的旧版同目录备份，避免未来升级误回灌
      for (const lp of legacyBackupPaths(distFile)) {
        try { fs.rmSync(lp, { force: true }); } catch { /* ignore */ }
      }
    }
    return { changed: true, backup: validBackup };
  });
}
