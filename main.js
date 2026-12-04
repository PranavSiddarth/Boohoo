const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, session, dialog } = require('electron');
const path = require('path');

// Prevent multiple duplicate Boohoo instances on Windows/Mac
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
  process.exit(0);
}

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let isQuitting = false;
let pomoVisible = true;

function quitCompletely() {
  if (isQuitting) return;
  isQuitting = true;
  try {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.removeAllListeners();
      overlayWindow.destroy();
    }
  } catch (_) {}
  try {
    if (tray && !tray.isDestroyed()) {
      tray.destroy();
    }
  } catch (_) {}
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.removeAllListeners('close');
      mainWindow.close();
    }
  } catch (_) {}
  app.quit();
}

function setupAppMenu() {
  if (process.platform === 'darwin') return;
  // Clean minimal menu on Windows (hidden by default; keeps Ctrl+Shift+R Force Reload)
  const template = [
    {
      label: 'Boohoo',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        { label: 'Quit Boohoo', accelerator: 'Alt+F4', click: () => quitCompletely() },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createOverlayWindow() {
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  overlayWindow = new BrowserWindow({
    width,
    height,
    x: 0,
    y: 0,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    focusable: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true);
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadFile(path.join(__dirname, 'src', 'frontend', 'overlay.html'));

  overlayWindow.on('close', () => {
    if (!isQuitting && process.platform !== 'darwin') {
      quitCompletely();
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 760,
    minWidth: 720,
    minHeight: 540,
    backgroundColor: '#14151a',
    title: 'Boohoo',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (process.platform !== 'darwin') {
    mainWindow.setMenuBarVisibility(false);
  }

  mainWindow.loadFile(path.join(__dirname, 'src', 'frontend', 'index.html'));

  mainWindow.on('close', (e) => {
    if (isQuitting) return;
    if (process.platform === 'darwin') {
      // Standard macOS behavior: red X hides to background/Dock; Cmd+Q quits
      e.preventDefault();
      mainWindow.hide();
    } else {
      // Windows/Linux: Alt+F4 or X completely quits app, overlay, and webcam
      e.preventDefault();
      quitCompletely();
    }
  });
}

function createTray() {
  const iconPath = path.join(__dirname, 'src', 'frontend', 'assets', 'ghost_reading.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip('Boohoo (Running in Background)');
  const menu = Menu.buildFromTemplate([
    { label: 'Open App & Detection View', click: () => { if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); } } },
    { label: 'Hide App to Background', click: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide(); } },
    { label: 'Toggle Pomodoro Overlay', click: () => {
      pomoVisible = !pomoVisible;
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('from-main', { type: 'pomo-visibility', visible: pomoVisible });
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('from-overlay', { type: 'pomo-visibility-sync', visible: pomoVisible });
      }
    }},
    { label: 'Force Reload', click: () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reloadIgnoringCache();
      if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.webContents.reloadIgnoringCache();
    }},
    { type: 'separator' },
    { label: 'Quit Boohoo', click: () => quitCompletely() },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else { mainWindow.show(); mainWindow.focus(); }
  });
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

let cameraConsentGranted = false;

app.whenReady().then(() => {
  setupAppMenu();

  // Explicit privacy-first camera consent prompt before webcam ever turns on
  session.defaultSession.setPermissionRequestHandler(async (_webContents, permission, callback) => {
    if (permission === 'media') {
      if (cameraConsentGranted) return callback(true);
      const { response } = await dialog.showMessageBox(mainWindow || undefined, {
        type: 'question',
        buttons: ['Allow Camera', 'Deny'],
        defaultId: 0,
        cancelId: 1,
        title: 'Camera Permission — Boohoo',
        message: 'Allow Boohoo to use your webcam?',
        detail: 'Boohoo runs 100% locally on your device to detect drowsiness. No video is ever recorded, stored, or sent anywhere.',
      });
      cameraConsentGranted = (response === 0);
      return callback(cameraConsentGranted);
    }
    callback(false);
  });

  if (process.platform === 'darwin' && app.dock) {
    const dockIcon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
    app.dock.setIcon(dockIcon);
    app.dock.show();
  }
  createOverlayWindow();
  createMainWindow();
  createTray();

  app.on('activate', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  ipcMain.on('hide-main-window', () => mainWindow && !mainWindow.isDestroyed() && mainWindow.hide());
  ipcMain.on('show-main-window', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  ipcMain.on('overlay-mouse', (_e, ignore) => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setIgnoreMouseEvents(!!ignore, { forward: true });
    }
  });

  ipcMain.on('to-overlay', (_e, payload) => {
    if (payload && payload.type === 'pomo-visibility') {
      pomoVisible = !!payload.visible;
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('from-main', payload);
    }
  });

  ipcMain.on('to-main', (_e, payload) => {
    if (payload && payload.type === 'pomo-visibility-sync') {
      pomoVisible = !!payload.visible;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('from-overlay', payload);
    }
  });
});

app.on('before-quit', () => {
  isQuitting = true;
  try {
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.destroy();
  } catch (_) {}
  try {
    if (tray && !tray.isDestroyed()) tray.destroy();
  } catch (_) {}
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' || isQuitting) {
    app.quit();
  }
});
