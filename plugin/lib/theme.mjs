// 多预设调色板（obsidian / qingci / warm / night-blue）→ codebuddy 6 个内置主题补丁/还原。
import fs from 'node:fs';
import { createRequire } from 'node:module';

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
    text: '#1f2328', primary: '#1f2328', background: '#ffffff',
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
    border: p.border || b.border,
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
    { name: 'dark', mode: 'dark', palette: preset.dark, mark: preset.marks.dark },
    { name: 'dark-ansi', mode: 'dark', palette: preset.dark, mark: preset.marks.dark },
    { name: 'dark-colorblind', mode: 'dark', palette: preset.darkColorblind, mark: preset.marks.dark },
    { name: 'light', mode: 'light', palette: preset.light, mark: preset.marks.light },
    { name: 'light-ansi', mode: 'light', palette: preset.light, mark: preset.marks.light },
    { name: 'light-colorblind', mode: 'light', palette: preset.lightColorblind, mark: preset.marks.light },
  ];
}

export const THEME_SPECS = specsForPreset('obsidian');

export function backupPath(distFile) {
  const own = distFile + '.orig-beautify';
  if (fs.existsSync(own)) return own;
  const legacy = distFile + '.orig-obsidian';
  return fs.existsSync(legacy) ? legacy : own;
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

function detectSlotPreset(slice, mode) {
  for (const name of PRESET_NAMES) {
    if (slice.includes(PRESETS[name].marks[mode])) return name;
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
  const backup = backupPath(distFile);
  return {
    ok: true,
    patched,
    preset: detectedPreset,
    themes,
    slotPresets,
    distFile,
    backup,
    hasBackup: fs.existsSync(backup),
    patchedCount: specs.filter((s) => themes[s.name]).length,
    total: specs.length,
  };
}

export function applyTheme(distFile, { preset = 'obsidian', force = false } = {}) {
  const targetPreset = resolvePreset(preset).name;
  const info = inspect(distFile, targetPreset);
  if (!info.ok) throw new Error(`dist 结构不匹配（${info.reason}）：${distFile}`);

  const specs = specsForPreset(targetPreset);
  const backup = backupPath(distFile);

  // 若已打过其他预设或 --force，优先从原始备份还原后再打新预设
  const switchingPreset = info.preset && info.preset !== targetPreset;
  let src;
  if (force || switchingPreset) {
    if (info.hasBackup) {
      fs.copyFileSync(backup, distFile);
      src = fs.readFileSync(backup, 'utf8');
    } else if (force) {
      throw new Error('找不到备份，无法重打；请重装 codebuddy 后再试');
    } else {
      src = fs.readFileSync(distFile, 'utf8');
    }
  } else {
    src = fs.readFileSync(distFile, 'utf8');
  }

  const missing = specs.filter((s) => force || switchingPreset || !info.themes[s.name]);
  if (!missing.length) return { changed: false, reason: 'already-applied', preset: targetPreset, backup };
  if (!info.hasBackup) fs.copyFileSync(distFile, backup);

  for (const spec of missing) {
    const span = colorsSpan(src, spec.name);
    if (!span) throw new Error(`主题锚点缺失：${spec.name}`);
    const body = JSON.stringify(buildTheme(spec.palette, spec.mode));
    if (!body.includes(spec.mark)) throw new Error(`补丁自检失败：${spec.name} 主色缺失`);
    JSON.parse(body);
    src = src.slice(0, span.start) + body + src.slice(span.end);
  }

  fs.writeFileSync(distFile, src);
  return { changed: true, preset: targetPreset, backup, patched: missing.map((s) => s.name) };
}

export function revertTheme(distFile) {
  const backup = backupPath(distFile);
  if (!fs.existsSync(backup)) return { changed: false, reason: 'no-backup' };
  fs.copyFileSync(backup, distFile);
  return { changed: true };
}
