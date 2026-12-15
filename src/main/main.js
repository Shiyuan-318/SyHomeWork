'use strict';

/**
 * SyHomeWork 主进程
 * 负责创建窗口、通过自定义 app:// 协议提供页面文件、数据读写以及系统交互（打开文件、通知、对话框）。
 * 渲染进程不开启 Node 集成，所有需要系统权限的操作都经由 preload 暴露的受控接口完成。
 */

const {
  app,
  BrowserWindow,
  Menu,
  clipboard,
  dialog,
  ipcMain,
  nativeTheme,
  net,
  Notification,
  protocol,
  screen,
  shell,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');

const APP_ROOT = app.getAppPath();
const RENDERER_DIR = path.join(APP_ROOT, 'src', 'renderer');
const ASSETS_DIR = path.join(APP_ROOT, 'assets');
const ICON = path.join(ASSETS_DIR, 'logo.ico');
/** Markdown 解析库的 ESM 文件（随 package.json 中的依赖版本一起解析） */
const MARKED_DIR = path.dirname(require.resolve('marked'));
const MARKED_FILES = new Set(['marked.esm.js', 'marked.esm.js.map']);
const DATA_FILE = path.join(app.getPath('userData'), 'homework.json');
const DATA_MAX_BYTES = 16 * 1024 * 1024;
/** 与作业数据分开保存的软件设置（主题、作业字号） */
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');

/** 自定义协议：app://syhomework/... */
const SCHEME = 'app';
const HOST = 'syhomework';
const PAGE_URL = `${SCHEME}://${HOST}/index.html`;

const TITLE_BAR_HEIGHT = 48;

/** 窗口背景色与系统窗口按钮的颜色，需要与页面样式（styles.css）保持一致 */
const CHROME_COLORS = {
  light: { background: '#f3f4f8', symbol: '#4b5060' },
  dark: { background: '#15161c', symbol: '#b9bdcb' },
};

/** 主题的可选值：跟随系统 / 浅色 / 深色 */
const THEMES = ['system', 'light', 'dark'];

/** 作业内容字号的默认值、允许范围和每次调整的步长（像素） */
const FONT_SIZE = Object.freeze({ min: 16, max: 48, step: 2, default: 24 });

/** 窗口的默认大小；屏幕较小时按屏幕的可用区域缩小 */
const WINDOW_SIZE = Object.freeze({ width: 1500, height: 960, margin: 60 });

/** 出于安全考虑，不允许通过链接直接打开的可执行文件类型 */
const BLOCKED_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.msp', '.mst', '.scr', '.pif', '.cpl', '.hta',
  '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.ps1', '.psm1', '.lnk', '.reg', '.url', '.jar',
]);

let mainWindow = null;
let allowClose = false;
let finishPendingClose = null;

/* ------------------------------------------------------------------ */
/* 自定义协议                                                          */
/* ------------------------------------------------------------------ */

function resolvePageFile(relative) {
  if (relative === '' || relative === 'index.html') {
    return path.join(RENDERER_DIR, 'index.html');
  }
  if (relative.startsWith('vendor/')) {
    // 只提供 Markdown 解析库本身和它的源映射文件
    const name = relative.slice('vendor/'.length);
    return MARKED_FILES.has(name) ? path.join(MARKED_DIR, name) : null;
  }
  if (relative.startsWith('assets/')) {
    return pathInside(ASSETS_DIR, relative.slice('assets/'.length));
  }
  return pathInside(RENDERER_DIR, relative);
}

/** 把相对路径解析到 base 目录内，拒绝任何目录穿越 */
function pathInside(base, relative) {
  const file = path.resolve(base, relative);
  if (file !== base && !file.startsWith(base + path.sep)) {
    return null;
  }
  return file;
}

function registerAppProtocol() {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true },
    },
  ]);
}

async function handleAppRequest(request) {
  try {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405 });
    }
    const url = new URL(request.url);
    if (url.host !== HOST) {
      return new Response('Not Found', { status: 404 });
    }
    const relative = decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const file = resolvePageFile(relative);
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return new Response('Not Found', { status: 404 });
    }
    const response = await net.fetch(pathToFileURL(file).href);
    const headers = new Headers(response.headers);
    // 页面文件随源码变化，禁用缓存以免修改后仍显示旧内容
    headers.set('Cache-Control', 'no-store');
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return new Response('Bad Request', { status: 400 });
  }
}

/* ------------------------------------------------------------------ */
/* 数据读写                                                            */
/* ------------------------------------------------------------------ */

function loadRawData() {
  if (!fs.existsSync(DATA_FILE)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (error) {
    // 数据文件损坏时先备份原文件，再以空数据启动，避免下一次保存把原内容直接覆盖掉
    const backup = `${DATA_FILE}.corrupt-${Date.now()}`;
    try {
      fs.renameSync(DATA_FILE, backup);
    } catch {
      // 备份失败也不阻断启动
    }
    console.error(`[SyHomeWork] 数据文件无法解析，已备份到 ${backup}`, error);
    return null;
  }
}

function saveRawData(payload) {
  const text = JSON.stringify(payload, null, 2);
  if (Buffer.byteLength(text, 'utf8') > DATA_MAX_BYTES) {
    throw new Error('数据体积超出上限，无法保存');
  }
  // 先写临时文件再替换，避免写入中途退出导致数据文件损坏
  const tempFile = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tempFile, text, 'utf8');
  fs.renameSync(tempFile, DATA_FILE);
}

/* ------------------------------------------------------------------ */
/* 设置与主题                                                          */
/* ------------------------------------------------------------------ */

function loadSettings() {
  try {
    const settings = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : {};
  } catch {
    // 文件不存在或无法解析时使用默认设置
    return {};
  }
}

function saveSettings(settings) {
  const tempFile = `${SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tempFile, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tempFile, SETTINGS_FILE);
}

function themeState() {
  return { preference: nativeTheme.themeSource, dark: nativeTheme.shouldUseDarkColors };
}

function chromeColors() {
  return nativeTheme.shouldUseDarkColors ? CHROME_COLORS.dark : CHROME_COLORS.light;
}

/** 窗口背景和系统窗口按钮（最小化 / 最大化 / 关闭）跟随当前主题 */
function applyWindowChrome() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const colors = chromeColors();
  mainWindow.setBackgroundColor(colors.background);
  mainWindow.setTitleBarOverlay({ color: colors.background, symbolColor: colors.symbol });
}

/** 启动时恢复上次选择的主题，要在创建窗口之前执行，这样窗口一出现就是对的颜色 */
function restoreTheme() {
  const saved = loadSettings().theme;
  if (THEMES.includes(saved)) nativeTheme.themeSource = saved;
}

/* ------------------------------------------------------------------ */
/* 系统交互                                                            */
/* ------------------------------------------------------------------ */

async function openLink(href) {
  if (typeof href !== 'string' || href.length === 0 || href.length > 4096) {
    return { ok: false, error: '链接无效' };
  }
  if (/^https?:\/\//i.test(href)) {
    await shell.openExternal(href);
    return { ok: true };
  }
  if (/^file:/i.test(href)) {
    let filePath;
    try {
      filePath = fileURLToPath(href);
    } catch {
      return { ok: false, error: '文件链接格式不正确' };
    }
    if (!fs.existsSync(filePath)) {
      return { ok: false, error: `文件不存在或已被移动：\n${filePath}` };
    }
    if (BLOCKED_EXTENSIONS.has(path.extname(filePath).toLowerCase())) {
      return { ok: false, error: `出于安全考虑，不直接打开可执行文件：\n${filePath}` };
    }
    const failure = await shell.openPath(filePath);
    return failure ? { ok: false, error: failure } : { ok: true };
  }
  return { ok: false, error: `不支持打开此类链接：${href.slice(0, 80)}` };
}

function showNotice(options) {
  if (!Notification.isSupported()) {
    return false;
  }
  const notification = new Notification({
    title: String(options.title || 'SyHomeWork').slice(0, 100),
    body: String(options.body || '').slice(0, 300),
    icon: ICON,
  });
  notification.on('click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
  notification.show();
  return true;
}

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function registerIpc() {
  ipcMain.handle('data:load', () => loadRawData());

  ipcMain.handle('data:save', (_event, payload) => {
    if (!payload || typeof payload !== 'object' || !Array.isArray(payload.records)) {
      throw new Error('数据格式不正确');
    }
    saveRawData(payload);
    return true;
  });

  ipcMain.handle('file:urls', (_event, paths) => {
    if (!Array.isArray(paths)) return [];
    return paths
      .filter((item) => typeof item === 'string' && item.length > 0 && item.length < 32768)
      .slice(0, 50)
      .map((item) => pathToFileURL(item).href);
  });

  ipcMain.handle('file:open', (_event, href) =>
    openLink(href).catch((error) => ({ ok: false, error: String(error && error.message ? error.message : error) })),
  );

  ipcMain.handle('clipboard:read', () => clipboard.readText());

  ipcMain.handle('clipboard:write', (_event, text) => {
    if (typeof text === 'string') clipboard.writeText(text);
  });

  ipcMain.handle('dialog:confirm', async (_event, options) => {
    const opts = options && typeof options === 'object' ? options : {};
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: String(opts.title || '请确认'),
      message: String(opts.message || ''),
      detail: opts.detail ? String(opts.detail) : undefined,
      buttons: [String(opts.cancelText || '取消'), String(opts.confirmText || '确定')],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    return response === 1;
  });

  ipcMain.handle('dialog:alert', async (_event, options) => {
    const opts = options && typeof options === 'object' ? options : {};
    await dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: String(opts.title || '提示'),
      message: String(opts.message || ''),
      detail: opts.detail ? String(opts.detail) : undefined,
      buttons: ['确定'],
      noLink: true,
    });
  });

  ipcMain.handle('app:notify', (_event, options) => {
    const opts = options && typeof options === 'object' ? options : {};
    return showNotice(opts);
  });

  ipcMain.handle('app:info', () => ({
    name: app.getName(),
    version: app.getVersion(),
  }));

  ipcMain.handle('theme:get', () => themeState());

  ipcMain.handle('theme:set', (_event, value) => {
    if (!THEMES.includes(value)) throw new Error('未知的主题');
    // themeSource 会同时影响页面的 prefers-color-scheme 和系统对话框等原生界面
    nativeTheme.themeSource = value;
    saveSettings({ ...loadSettings(), theme: value });
    return themeState();
  });

  /** 启动时同步读取作业字号的设置，这样页面第一次显示时就能用上保存过的字号 */
  ipcMain.on('font-size:initial', (event) => {
    const saved = Number(loadSettings().fontSize);
    const valid = Number.isInteger(saved) && saved >= FONT_SIZE.min && saved <= FONT_SIZE.max;
    event.returnValue = { ...FONT_SIZE, value: valid ? saved : null };
  });

  ipcMain.handle('font-size:save', (_event, value) => {
    if (!Number.isInteger(value) || value < FONT_SIZE.min || value > FONT_SIZE.max) {
      throw new Error('字号超出允许的范围');
    }
    saveSettings({ ...loadSettings(), fontSize: value });
    return value;
  });

  /** 渲染进程已把未保存的内容写入磁盘，可以继续关闭窗口 */
  ipcMain.handle('app:flushed', () => {
    if (finishPendingClose) finishPendingClose();
  });
}

/* ------------------------------------------------------------------ */
/* 窗口                                                                */
/* ------------------------------------------------------------------ */

function adjustZoom(delta) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const webContents = mainWindow.webContents;
  const level = Math.min(3, Math.max(-3, webContents.getZoomLevel() + delta));
  webContents.setZoomLevel(level);
}

function bindShortcuts(webContents) {
  webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const command = input.control || input.meta;
    const key = String(input.key || '').toLowerCase();

    // 缩放：Ctrl + 加号 / 减号 / 0
    if (command && !input.alt) {
      if (key === '=' || key === '+') {
        event.preventDefault();
        adjustZoom(0.5);
      } else if (key === '-') {
        event.preventDefault();
        adjustZoom(-0.5);
      } else if (key === '0' && !input.shift) {
        event.preventDefault();
        webContents.setZoomLevel(0);
      }
    }

    // 开发环境下可用 F12 或 Ctrl+Shift+I 打开开发者工具
    if (!app.isPackaged && (input.key === 'F12' || (command && input.shift && key === 'i'))) {
      webContents.toggleDevTools();
    }
  });
}

/** 关闭窗口前先通知渲染进程保存，避免丢失最后几百毫秒内的输入 */
function requestClose() {
  const win = mainWindow;
  if (!win || finishPendingClose) return;
  const finish = () => {
    finishPendingClose = null;
    allowClose = true;
    if (!win.isDestroyed()) win.destroy();
  };
  // 渲染进程无响应时，超时后仍然关闭
  const timer = setTimeout(finish, 1500);
  finishPendingClose = () => {
    clearTimeout(timer);
    finish();
  };
  win.webContents.send('app:flush');
}

function createWindow() {
  const colors = chromeColors();
  // 屏幕较小时，窗口不超出屏幕的可用区域
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.max(1000, Math.min(WINDOW_SIZE.width, workArea.width - WINDOW_SIZE.margin)),
    height: Math.max(640, Math.min(WINDOW_SIZE.height, workArea.height - WINDOW_SIZE.margin)),
    minWidth: 1000,
    minHeight: 640,
    show: false,
    title: 'SyHomeWork',
    backgroundColor: colors.background,
    icon: ICON,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: colors.background,
      symbolColor: colors.symbol,
      height: TITLE_BAR_HEIGHT,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  bindShortcuts(mainWindow.webContents);

  // 页面只允许停留在本地页面；外部链接交给系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (url !== PAGE_URL) event.preventDefault();
  });

  mainWindow.on('close', (event) => {
    if (allowClose) return;
    event.preventDefault();
    requestClose();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.loadURL(PAGE_URL);
}

/* ------------------------------------------------------------------ */
/* 启动                                                                */
/* ------------------------------------------------------------------ */

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  registerAppProtocol();
  restoreTheme();

  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  // 系统主题变化，或者用户切换了主题
  nativeTheme.on('updated', applyWindowChrome);

  // 系统注销或关机时不再等待保存
  app.on('session-end', () => {
    allowClose = true;
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle(SCHEME, handleAppRequest);
    registerIpc();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}
