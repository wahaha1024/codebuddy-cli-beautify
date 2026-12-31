'use strict';

// 统一色板定义（CommonJS，供 theme.mjs 与 statusbar.cjs 共同引用）
// 4 套预设：
//   - obsidian   : OMP Obsidian 深紫（默认，兼容 v1.x）
//   - qingci     : 青瓷 Qingci（移植自 oh-my-claude claude-qingci，清冷青绿 + 朱砂点缀）
//   - warm       : 暖炭 / 暖纸（移植自 oh-my-claude claude-warm / claude-warm-light）
//   - night-blue : Tokyo Night 深蓝青（移植自 oh-my-claude night-blue）

const OBSIDIAN_DARK = {
  accent: '#9d7aff',
  border: '#3a3352',
  borderAccent: '#4a4166',
  borderMuted: '#2a2540',
  success: '#6a9a6a',
  error: '#b84a2c',
  warning: '#d97651',
  info: '#6f8fae',
  muted: '#5a524b',
  dim: '#4a433d',
  text: '#cac5bd',
  selectedBg: '#2a2540',
  userMessageBg: '#3a3352',
  toolSuccessBg: '#1f2520',
  toolErrorBg: '#2a1f1d',
  mdHeading: '#9d7aff',
  mdLink: '#8bb88b',
  mdLinkUrl: '#6a9a6a',
  mdCode: '#d97651',
  syntaxKeyword: '#9d7aff',
  syntaxFunction: '#8bb88b',
  syntaxString: '#6a9a6a',
  syntaxNumber: '#d97651',
  syntaxVariable: '#e4e0d8',
  syntaxComment: '#5a524b',
  pythonMode: '#f0c040',
  logo: '#9d7aff',
  logoGlow: '#c3a8ff',
  ansi: [
    '#3a3530', '#c45a3a', '#6a9a6a', '#c9a24a',
    '#6f8fae', '#a87a9a', '#6a9e9e', '#cac5bd',
    '#776e65', '#d97651', '#8bb88b', '#e0c070',
    '#93b0cc', '#c69ab8', '#8cbcbc', '#e4e0d8',
  ],
};

const OBSIDIAN_DARK_CB = {
  ...OBSIDIAN_DARK,
  success: '#8ab4f8', error: '#f8b878', warning: '#fdd663', info: '#c4a8f8',
  mdLink: '#8ab4f8', mdLinkUrl: '#78b8d8', mdCode: '#f8b878',
  syntaxKeyword: '#c4a8f8', syntaxFunction: '#8ab4f8', syntaxString: '#78b8d8',
  syntaxNumber: '#f8b878', syntaxVariable: '#e4e0d8',
  ansi: [
    '#3a3530', '#f8b878', '#8ab4f8', '#fdd663',
    '#c4a8f8', '#d8a8d8', '#78d9ec', '#cac5bd',
    '#776e65', '#f8b878', '#8ab4f8', '#fdd663',
    '#c4a8f8', '#d8a8d8', '#78d9ec', '#e4e0d8',
  ],
};

const OBSIDIAN_LIGHT = {
  accent: '#6a3fb0',
  border: '#b9b2cc',
  borderAccent: '#9d7aff',
  borderMuted: '#e6e1f0',
  success: '#1a7f37',
  error: '#c62828',
  warning: '#9a6700',
  info: '#0b62b3',
  muted: '#6b7280',
  dim: '#8b949e',
  text: '#1f2328',
  selectedBg: '#e6ddff',
  userMessageBg: '#f0ebfa',
  toolSuccessBg: '#e8f5e9',
  toolErrorBg: '#fdecea',
  mdHeading: '#6a3fb0',
  mdLink: '#0b62b3',
  mdLinkUrl: '#1a7f37',
  mdCode: '#9a6700',
  syntaxKeyword: '#6a3fb0',
  syntaxFunction: '#0b62b3',
  syntaxString: '#1a7f37',
  syntaxNumber: '#9a6700',
  syntaxVariable: '#1f2328',
  syntaxComment: '#6b7280',
  pythonMode: '#8a5a00',
  logo: '#6a3fb0',
  logoGlow: '#9d7aff',
  ansi: [
    '#4b5563', '#c62828', '#1a7f37', '#9a6700',
    '#0b62b3', '#8e3b8e', '#0b7285', '#1f2328',
    '#8b949e', '#d32f2f', '#2e7d32', '#b7791f',
    '#1565c0', '#7b3fa0', '#0f7b8a', '#374151',
  ],
};

const OBSIDIAN_LIGHT_CB = {
  ...OBSIDIAN_LIGHT,
  success: '#0055aa', error: '#b35b00', warning: '#8a5a00', info: '#5b2ea8',
  mdLink: '#0055aa', mdLinkUrl: '#0055aa', mdCode: '#b35b00',
  syntaxKeyword: '#5b2ea8', syntaxFunction: '#0055aa', syntaxString: '#0b6b8a',
  syntaxNumber: '#b35b00', syntaxVariable: '#1f2328',
  ansi: [
    '#4b5563', '#b35b00', '#0055aa', '#8a5a00',
    '#5b2ea8', '#8e3b8e', '#0b7285', '#1f2328',
    '#8b949e', '#b35b00', '#0055aa', '#8a5a00',
    '#5b2ea8', '#8e3b8e', '#0b7285', '#374151',
  ],
};

// 青瓷 Qingci（移植自 oh-my-claude claude-qingci）
const QINGCI_LIGHT = {
  accent: '#126e82',
  border: '#b5c8c1',
  borderAccent: '#126e82',
  borderMuted: '#d7e4dc',
  success: '#1a6840',
  error: '#bc3a46',
  warning: '#66462a',
  info: '#126e82',
  muted: '#495c69',
  dim: '#7d8983',
  text: '#2b333e',
  selectedBg: '#d7e4dc',
  userMessageBg: '#e8f0ec',
  toolSuccessBg: '#dff0e6',
  toolErrorBg: '#f9e3e5',
  mdHeading: '#bc3a46',
  mdLink: '#126e82',
  mdLinkUrl: '#1a6840',
  mdCode: '#1a6840',
  syntaxKeyword: '#813c85',
  syntaxFunction: '#126e82',
  syntaxString: '#1a6840',
  syntaxNumber: '#bc3a46',
  syntaxVariable: '#2b333e',
  syntaxComment: '#495c69',
  pythonMode: '#66462a',
  logo: '#126e82',
  logoGlow: '#2fa4b8',
  ansi: [
    '#495c69', '#bc3a46', '#1a6840', '#66462a',
    '#126e82', '#813c85', '#1b7f79', '#2b333e',
    '#7d8983', '#d44c59', '#248252', '#855c38',
    '#198ca5', '#9c4fa1', '#229e96', '#3d4856',
  ],
};

const QINGCI_LIGHT_CB = {
  ...QINGCI_LIGHT,
  success: '#0055aa', error: '#b35b00', warning: '#8a5a00', info: '#126e82',
  mdLink: '#0055aa', mdCode: '#126e82',
};

const QINGCI_DARK = {
  accent: '#4eb8c9',
  border: '#2d4549',
  borderAccent: '#3d6368',
  borderMuted: '#203236',
  success: '#63b98a',
  error: '#e06c75',
  warning: '#d6a672',
  info: '#4eb8c9',
  muted: '#7d9398',
  dim: '#586d72',
  text: '#d7e4dc',
  selectedBg: '#233b3f',
  userMessageBg: '#1c2f33',
  toolSuccessBg: '#1b3027',
  toolErrorBg: '#321e21',
  mdHeading: '#e06c75',
  mdLink: '#4eb8c9',
  mdLinkUrl: '#63b98a',
  mdCode: '#63b98a',
  syntaxKeyword: '#c586c9',
  syntaxFunction: '#4eb8c9',
  syntaxString: '#63b98a',
  syntaxNumber: '#e06c75',
  syntaxVariable: '#e8f0ec',
  syntaxComment: '#7d9398',
  pythonMode: '#d6a672',
  logo: '#4eb8c9',
  logoGlow: '#82d8e6',
  ansi: [
    '#2d4549', '#e06c75', '#63b98a', '#d6a672',
    '#4eb8c9', '#c586c9', '#56c2b8', '#d7e4dc',
    '#586d72', '#ec858d', '#7fd1a4', '#e5be91',
    '#7ad0de', '#d8a2dc', '#7ad8cf', '#e8f0ec',
  ],
};

const QINGCI_DARK_CB = {
  ...QINGCI_DARK,
  success: '#8ab4f8', error: '#f8b878', warning: '#fdd663', info: '#4eb8c9',
};

// 暖炭 / 暖纸 Warm（移植自 oh-my-claude claude-warm & claude-warm-light）
const WARM_DARK = {
  accent: '#d97757',
  border: '#4a3d33',
  borderAccent: '#6b5344',
  borderMuted: '#2f2722',
  success: '#a3b18a',
  error: '#e5534b',
  warning: '#e0a458',
  info: '#d97757',
  muted: '#a8998a',
  dim: '#8a7b6e',
  text: '#f5e6d3',
  selectedBg: '#4a2a1c',
  userMessageBg: '#3b2419',
  toolSuccessBg: '#232a20',
  toolErrorBg: '#331d1b',
  mdHeading: '#d97757',
  mdLink: '#d97757',
  mdLinkUrl: '#a3b18a',
  mdCode: '#e0a458',
  syntaxKeyword: '#d97757',
  syntaxFunction: '#e0a458',
  syntaxString: '#a3b18a',
  syntaxNumber: '#c49bbb',
  syntaxVariable: '#f5e6d3',
  syntaxComment: '#8a7b6e',
  pythonMode: '#e0a458',
  logo: '#d97757',
  logoGlow: '#f0a082',
  ansi: [
    '#3a3029', '#e5534b', '#a3b18a', '#e0a458',
    '#d97757', '#c49bbb', '#8ab0ab', '#f5e6d3',
    '#6e5f53', '#ef736c', '#b9c7a3', '#edc07e',
    '#e89578', '#d6b4ce', '#a6c7c2', '#fff4e6',
  ],
};

const WARM_DARK_CB = {
  ...WARM_DARK,
  success: '#8ab4f8', error: '#f8b878', warning: '#fdd663', info: '#d97757',
};

const WARM_LIGHT = {
  accent: '#b45309',
  border: '#cbb9a8',
  borderAccent: '#b45309',
  borderMuted: '#e3d3c4',
  success: '#4d7c3f',
  error: '#c0392b',
  warning: '#a16207',
  info: '#b45309',
  muted: '#7a6a5c',
  dim: '#9b8b7c',
  text: '#3d2f24',
  selectedBg: '#f7ede4',
  userMessageBg: '#fbf7f2',
  toolSuccessBg: '#ebf3e6',
  toolErrorBg: '#fae5e3',
  mdHeading: '#b45309',
  mdLink: '#b45309',
  mdLinkUrl: '#4d7c3f',
  mdCode: '#a16207',
  syntaxKeyword: '#b45309',
  syntaxFunction: '#a06a8f',
  syntaxString: '#4d7c3f',
  syntaxNumber: '#c0392b',
  syntaxVariable: '#3d2f24',
  syntaxComment: '#7a6a5c',
  pythonMode: '#a16207',
  logo: '#b45309',
  logoGlow: '#d97706',
  ansi: [
    '#5c4a3d', '#c0392b', '#4d7c3f', '#a16207',
    '#b45309', '#a06a8f', '#2e7d7b', '#3d2f24',
    '#9b8b7c', '#d64c3d', '#6b8e5a', '#ca8a04',
    '#d97706', '#b882a6', '#3d9996', '#574436',
  ],
};

const WARM_LIGHT_CB = {
  ...WARM_LIGHT,
  success: '#0055aa', error: '#b35b00', warning: '#8a5a00', info: '#b45309',
};

// Night Blue（移植自 oh-my-claude night-blue / Tokyo Night）
const NIGHT_BLUE_DARK = {
  accent: '#7aa2f7',
  border: '#3b4261',
  borderAccent: '#545c7e',
  borderMuted: '#232c52',
  success: '#9ece6a',
  error: '#f7768e',
  warning: '#e0af68',
  info: '#7aa2f7',
  muted: '#9aa5ce',
  dim: '#565f89',
  text: '#c0caf5',
  selectedBg: '#232c52',
  userMessageBg: '#15204a',
  toolSuccessBg: '#1d2b24',
  toolErrorBg: '#321c27',
  mdHeading: '#8fb8ff',
  mdLink: '#7aa2f7',
  mdLinkUrl: '#9ece6a',
  mdCode: '#9fe7ff',
  syntaxKeyword: '#bb9af7',
  syntaxFunction: '#7aa2f7',
  syntaxString: '#9ece6a',
  syntaxNumber: '#ff9e64',
  syntaxVariable: '#c0caf5',
  syntaxComment: '#565f89',
  pythonMode: '#e0af68',
  logo: '#7aa2f7',
  logoGlow: '#9fe7ff',
  ansi: [
    '#3b4261', '#f7768e', '#9ece6a', '#e0af68',
    '#7aa2f7', '#bb9af7', '#7dcfff', '#c0caf5',
    '#565f89', '#ff8da1', '#b9e38a', '#f0c684',
    '#9bbcff', '#d2b8ff', '#9fe7ff', '#ffffff',
  ],
};

const NIGHT_BLUE_DARK_CB = {
  ...NIGHT_BLUE_DARK,
  success: '#7dcfff', error: '#ff9e64', warning: '#e0af68', info: '#7aa2f7',
};

const NIGHT_BLUE_LIGHT = {
  accent: '#2563eb',
  border: '#b8c4e0',
  borderAccent: '#2563eb',
  borderMuted: '#e2e8f7',
  success: '#15803d',
  error: '#dc2626',
  warning: '#b45309',
  info: '#2563eb',
  muted: '#52607a',
  dim: '#7c8aa6',
  text: '#1e293b',
  selectedBg: '#dbeafe',
  userMessageBg: '#eff6ff',
  toolSuccessBg: '#dcfce7',
  toolErrorBg: '#fee2e2',
  mdHeading: '#2563eb',
  mdLink: '#1d4ed8',
  mdLinkUrl: '#15803d',
  mdCode: '#0369a1',
  syntaxKeyword: '#7c3aed',
  syntaxFunction: '#2563eb',
  syntaxString: '#15803d',
  syntaxNumber: '#c2410c',
  syntaxVariable: '#1e293b',
  syntaxComment: '#64748b',
  pythonMode: '#b45309',
  logo: '#2563eb',
  logoGlow: '#60a5fa',
  ansi: [
    '#475569', '#dc2626', '#15803d', '#b45309',
    '#2563eb', '#7c3aed', '#0284c7', '#1e293b',
    '#7c8aa6', '#ef4444', '#16a34a', '#d97706',
    '#3b82f6', '#8b5cf6', '#0ea5e9', '#334155',
  ],
};

const NIGHT_BLUE_LIGHT_CB = {
  ...NIGHT_BLUE_LIGHT,
  success: '#0055aa', error: '#b35b00', warning: '#8a5a00', info: '#2563eb',
};

const PRESETS = {
  obsidian: {
    name: 'obsidian',
    label: 'Obsidian 曜石紫',
    description: 'OMP Obsidian 深紫配色（默认）',
    marks: { dark: '"logo":{"edge":"#9d7aff"', light: '"logo":{"edge":"#6a3fb0"' },
    dark: OBSIDIAN_DARK,
    darkColorblind: OBSIDIAN_DARK_CB,
    light: OBSIDIAN_LIGHT,
    lightColorblind: OBSIDIAN_LIGHT_CB,
    hud: {
      dark: {
        model: '#9d7aff', dir: '#5cd9ff', git: '#a6e3a1', dirty: '#e5c07b',
        ctxOk: '#56b6c2', ctxWarn: '#e5c07b', ctxHot: '#e5534b',
        input: '#a6e3a1', output: '#5cd9ff', cache: '#e5c07b', cacheHit: '#56b6c2',
        speed: '#5cd9ff', cost: '#ffc942', time: '#ffc942',
        effort: '#c3a8ff', perm: '#e5c07b',
        toolRun: '#e5c07b', toolName: '#5cd9ff', toolDone: '#a6e3a1',
        agent: '#9d7aff', todo: '#c3a8ff', diffAdd: '#a6e3a1', diffDel: '#e5534b',
        muted: '#8a7b6e', dim: '#5a524b', sep: '#4a433d', text: '#cac5bd',
      },
      light: {
        model: '#8839ef', dir: '#179299', git: '#40a02b', dirty: '#df8e1d',
        ctxOk: '#7287fd', ctxWarn: '#df8e1d', ctxHot: '#d20f39',
        input: '#40a02b', output: '#8839ef', cache: '#df8e1d', cacheHit: '#179299',
        speed: '#209fb5', cost: '#e64553', time: '#df8e1d',
        effort: '#8839ef', perm: '#df8e1d',
        toolRun: '#df8e1d', toolName: '#179299', toolDone: '#40a02b',
        agent: '#8839ef', todo: '#6a3fb0', diffAdd: '#1a7f37', diffDel: '#d20f39',
        muted: '#6c6f85', dim: '#8b949e', sep: '#bcc0cc', text: '#1f2328',
      },
    },
    powerline: {
      dark: {
        bg: { accent: '#9d7aff', a: '#343a52', b: '#2a2f45' },
        fg: {
          onAccent: '#1a1b26', text: '#c0caf5', muted: '#8a94b8',
          success: '#9ece6a', warn: '#e0af68', hot: '#f7768e', info: '#7aa2f7', accent: '#9d7aff',
        },
      },
      light: {
        bg: { accent: '#6a3fb0', a: '#eceff6', b: '#e3e7f0' },
        fg: {
          onAccent: '#ffffff', text: '#1f2328', muted: '#57606a',
          success: '#1a7f37', warn: '#9a6700', hot: '#c62828', info: '#0b62b3', accent: '#6a3fb0',
        },
      },
    },
  },
  qingci: {
    name: 'qingci',
    label: 'Qingci 青瓷',
    description: '移植自 oh-my-claude 青瓷主题：清冷青绿 + 朱砂点缀',
    marks: { dark: '"logo":{"edge":"#4eb8c9"', light: '"logo":{"edge":"#126e82"' },
    dark: QINGCI_DARK,
    darkColorblind: QINGCI_DARK_CB,
    light: QINGCI_LIGHT,
    lightColorblind: QINGCI_LIGHT_CB,
    hud: {
      dark: {
        model: '#4eb8c9', dir: '#d7e4dc', git: '#63b98a', dirty: '#d6a672',
        ctxOk: '#4eb8c9', ctxWarn: '#d6a672', ctxHot: '#e06c75',
        input: '#63b98a', output: '#d7e4dc', cache: '#d6a672', cacheHit: '#63b98a',
        speed: '#56c2b8', cost: '#d6a672', time: '#d6a672',
        effort: '#c586c9', perm: '#e06c75',
        toolRun: '#d6a672', toolName: '#4eb8c9', toolDone: '#63b98a',
        agent: '#c586c9', todo: '#4eb8c9', diffAdd: '#63b98a', diffDel: '#e06c75',
        muted: '#7d9398', dim: '#586d72', sep: '#2d4549', text: '#d7e4dc',
      },
      light: {
        model: '#126e82', dir: '#2b333e', git: '#1a6840', dirty: '#66462a',
        ctxOk: '#126e82', ctxWarn: '#66462a', ctxHot: '#bc3a46',
        input: '#1a6840', output: '#813c85', cache: '#66462a', cacheHit: '#1a6840',
        speed: '#126e82', cost: '#bc3a46', time: '#66462a',
        effort: '#813c85', perm: '#bc3a46',
        toolRun: '#66462a', toolName: '#126e82', toolDone: '#1a6840',
        agent: '#813c85', todo: '#126e82', diffAdd: '#1a6840', diffDel: '#bc3a46',
        muted: '#495c69', dim: '#7d8983', sep: '#c7d9cf', text: '#2b333e',
      },
    },
    powerline: {
      dark: {
        bg: { accent: '#4eb8c9', a: '#243a3e', b: '#1c2f33' },
        fg: {
          onAccent: '#132022', text: '#d7e4dc', muted: '#7d9398',
          success: '#63b98a', warn: '#d6a672', hot: '#e06c75', info: '#4eb8c9', accent: '#4eb8c9',
        },
      },
      light: {
        bg: { accent: '#126e82', a: '#e8f0ec', b: '#d7e4dc' },
        fg: {
          onAccent: '#ffffff', text: '#2b333e', muted: '#495c69',
          success: '#1a6840', warn: '#66462a', hot: '#bc3a46', info: '#126e82', accent: '#126e82',
        },
      },
    },
  },
  warm: {
    name: 'warm',
    label: 'Warm 暖炭/暖纸',
    description: '移植自 oh-my-claude 暖炭与暖纸主题：陶土橙 + 暖棕',
    marks: { dark: '"logo":{"edge":"#d97757"', light: '"logo":{"edge":"#b45309"' },
    dark: WARM_DARK,
    darkColorblind: WARM_DARK_CB,
    light: WARM_LIGHT,
    lightColorblind: WARM_LIGHT_CB,
    hud: {
      dark: {
        model: '#d97757', dir: '#f5e6d3', git: '#a3b18a', dirty: '#e0a458',
        ctxOk: '#a3b18a', ctxWarn: '#e0a458', ctxHot: '#e5534b',
        input: '#a3b18a', output: '#f5e6d3', cache: '#e0a458', cacheHit: '#a3b18a',
        speed: '#e0a458', cost: '#e0a458', time: '#e0a458',
        effort: '#c49bbb', perm: '#d97757',
        toolRun: '#e0a458', toolName: '#d97757', toolDone: '#a3b18a',
        agent: '#c49bbb', todo: '#d97757', diffAdd: '#a3b18a', diffDel: '#e5534b',
        muted: '#a8998a', dim: '#8a7b6e', sep: '#5c4a3d', text: '#f5e6d3',
      },
      light: {
        model: '#b45309', dir: '#3d2f24', git: '#4d7c3f', dirty: '#b45309',
        ctxOk: '#4d7c3f', ctxWarn: '#b45309', ctxHot: '#c0392b',
        input: '#4d7c3f', output: '#3d2f24', cache: '#b45309', cacheHit: '#4d7c3f',
        speed: '#a16207', cost: '#c0392b', time: '#a16207',
        effort: '#a06a8f', perm: '#b45309',
        toolRun: '#b45309', toolName: '#a16207', toolDone: '#4d7c3f',
        agent: '#a06a8f', todo: '#b45309', diffAdd: '#4d7c3f', diffDel: '#c0392b',
        muted: '#7a6a5c', dim: '#9b8b7c', sep: '#e3d3c4', text: '#3d2f24',
      },
    },
    powerline: {
      dark: {
        bg: { accent: '#d97757', a: '#3b2e26', b: '#2f251f' },
        fg: {
          onAccent: '#1a1410', text: '#f5e6d3', muted: '#a8998a',
          success: '#a3b18a', warn: '#e0a458', hot: '#e5534b', info: '#d97757', accent: '#d97757',
        },
      },
      light: {
        bg: { accent: '#b45309', a: '#fbf7f2', b: '#f7ede4' },
        fg: {
          onAccent: '#ffffff', text: '#3d2f24', muted: '#7a6a5c',
          success: '#4d7c3f', warn: '#b45309', hot: '#c0392b', info: '#a16207', accent: '#b45309',
        },
      },
    },
  },
  'night-blue': {
    name: 'night-blue',
    label: 'Night Blue 夜蓝',
    description: '移植自 oh-my-claude Tokyo Night 夜蓝青配色',
    marks: { dark: '"logo":{"edge":"#7aa2f7"', light: '"logo":{"edge":"#2563eb"' },
    dark: NIGHT_BLUE_DARK,
    darkColorblind: NIGHT_BLUE_DARK_CB,
    light: NIGHT_BLUE_LIGHT,
    lightColorblind: NIGHT_BLUE_LIGHT_CB,
    hud: {
      dark: {
        model: '#7aa2f7', dir: '#c0caf5', git: '#9ece6a', dirty: '#e0af68',
        ctxOk: '#7aa2f7', ctxWarn: '#e0af68', ctxHot: '#f7768e',
        input: '#9ece6a', output: '#9fe7ff', cache: '#e0af68', cacheHit: '#9ece6a',
        speed: '#7dcfff', cost: '#e0af68', time: '#e0af68',
        effort: '#bb9af7', perm: '#ff9e64',
        toolRun: '#e0af68', toolName: '#7aa2f7', toolDone: '#9ece6a',
        agent: '#bb9af7', todo: '#7aa2f7', diffAdd: '#9ece6a', diffDel: '#f7768e',
        muted: '#9aa5ce', dim: '#565f89', sep: '#3b4261', text: '#c0caf5',
      },
      light: {
        model: '#2563eb', dir: '#1e293b', git: '#15803d', dirty: '#b45309',
        ctxOk: '#2563eb', ctxWarn: '#b45309', ctxHot: '#dc2626',
        input: '#15803d', output: '#7c3aed', cache: '#b45309', cacheHit: '#0284c7',
        speed: '#0284c7', cost: '#dc2626', time: '#b45309',
        effort: '#7c3aed', perm: '#c2410c',
        toolRun: '#b45309', toolName: '#2563eb', toolDone: '#15803d',
        agent: '#7c3aed', todo: '#2563eb', diffAdd: '#15803d', diffDel: '#dc2626',
        muted: '#52607a', dim: '#7c8aa6', sep: '#cbd5e1', text: '#1e293b',
      },
    },
    powerline: {
      dark: {
        bg: { accent: '#7aa2f7', a: '#232c52', b: '#1a2240' },
        fg: {
          onAccent: '#0d0f17', text: '#c0caf5', muted: '#9aa5ce',
          success: '#9ece6a', warn: '#e0af68', hot: '#f7768e', info: '#7dcfff', accent: '#7aa2f7',
        },
      },
      light: {
        bg: { accent: '#2563eb', a: '#eff6ff', b: '#dbeafe' },
        fg: {
          onAccent: '#ffffff', text: '#1e293b', muted: '#52607a',
          success: '#15803d', warn: '#b45309', hot: '#dc2626', info: '#0284c7', accent: '#2563eb',
        },
      },
    },
  },
};

const PRESET_NAMES = Object.keys(PRESETS);

function resolvePreset(name) {
  const key = String(name || '').trim().toLowerCase();
  return PRESETS[key] || PRESETS.obsidian;
}

module.exports = {
  PRESETS,
  PRESET_NAMES,
  resolvePreset,
  OBSIDIAN_DARK,
  OBSIDIAN_DARK_CB,
  OBSIDIAN_LIGHT,
  OBSIDIAN_LIGHT_CB,
};
