const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage } = require('electron');
const path = require('path');

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let isQuitting = false;
let pomoVisible = true;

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
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 900,
    height: 760,
    minWidth: 720,
    minHeight: 540,
    backgroundColor: '#14151a',
    title: 'Boohoo',
    icon: path.join(__dirname, 'build', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'src', 'frontend', 'index.html'));

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const iconPath = path.join(__dirname, 'src', 'frontend', 'assets', 'ghost_reading.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip('Boohoo (Running in Background)');
  const menu = Menu.buildFromTemplate([
    { label: 'Open App & Detection View', click: () => { mainWindow.show(); mainWindow.focus(); } },
    { label: 'Hide App to Background', click: () => mainWindow.hide() },
    { label: 'Toggle Pomodoro Overlay', click: () => {
      pomoVisible = !pomoVisible;
      if (overlayWindow && !overlayWindow.isDestroyed()) {
        overlayWindow.webContents.send('from-main', { type: 'pomo-visibility', visible: pomoVisible });
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('from-overlay', { type: 'pomo-visibility-sync', visible: pomoVisible });
      }
    }},
    { type: 'separator' },
    { label: 'Quit Boohoo', click: () => { isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (mainWindow.isVisible()) mainWindow.hide();
    else { mainWindow.show(); mainWindow.focus(); }
  });
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) {
    const dockIcon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png'));
    app.dock.setIcon(dockIcon);
    app.dock.show();
  }
  createOverlayWindow();
  createMainWindow();
  createTray();

  app.on('activate', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  ipcMain.on('hide-main-window', () => mainWindow && mainWindow.hide());
  ipcMain.on('show-main-window', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });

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

app.on('before-quit', () => { isQuitting = true; });
