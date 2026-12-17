// BOKK TV Desktop (Windows) — Electron Main Process (Optimisé Démarrage Instantané & Accélération GPU)
'use strict';

const { app, BrowserWindow, Menu, shell, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const { createDesktopServer } = require('./server');

// ── Accélération matérielle GPU, décodage vidéo matériel (H.264/HEVC) & audio instantané sans geste utilisateur ──
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('enable-accelerated-video-decode');
app.commandLine.appendSwitch('enable-features', 'PlatformHEVCDecoderSupport,CanvasOopRasterization');

let mainWindow = null;
let desktopServer = null;
let serverUrl = '';

// Une seule instance ouverte simultanément
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getAppIconPath() {
  const icoPath = path.join(__dirname, 'build', 'icon.ico');
  if (fs.existsSync(icoPath)) return icoPath;
  const pngPath = path.join(__dirname, 'build', 'icon.png');
  if (fs.existsSync(pngPath)) return pngPath;
  const siteFav = path.join(__dirname, '..', 'site', 'favicon.png');
  return fs.existsSync(siteFav) ? siteFav : undefined;
}

function buildDesktopMenu() {
  const template = [
    {
      label: 'BOKK TV',
      submenu: [
        {
          label: '🏠 Accueil & Chaînes',
          click: () => mainWindow && serverUrl && mainWindow.loadURL(`${serverUrl}/`),
        },
        {
          label: '📺 Mode TV Grand Écran',
          accelerator: 'CmdOrCtrl+T',
          click: () => mainWindow && serverUrl && mainWindow.loadURL(`${serverUrl}/tv/`),
        },
        { type: 'separator' },
        {
          label: '🔄 Actualiser le catalogue',
          accelerator: 'F5',
          click: () => mainWindow && mainWindow.webContents.reloadIgnoringCache(),
        },
        {
          label: '⛶ Plein Écran',
          accelerator: 'F11',
          click: () => mainWindow && mainWindow.setFullScreen(!mainWindow.isFullScreen()),
        },
        { type: 'separator' },
        { label: 'Quitter BOKK TV', role: 'quit' },
      ],
    },
    {
      label: 'Affichage',
      submenu: [
        { label: 'Zoom +', role: 'zoomIn' },
        { label: 'Zoom -', role: 'zoomOut' },
        { label: 'Taille normale', role: 'resetZoom' },
        { type: 'separator' },
        { label: 'Outils développeur', accelerator: 'CmdOrCtrl+Shift+I', role: 'toggleDevTools' },
      ],
    },
  ];
  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);
}

async function createMainWindow() {
  desktopServer = createDesktopServer({ port: 18080 });
  const started = await desktopServer.start();
  serverUrl = started.url;

  // Préchauffage asynchrone en RAM de /api/auth/catalog/sync (pendant l'ouverture de la fenêtre)
  if (typeof desktopServer.prewarmCatalogSync === 'function') {
    desktopServer.prewarmCatalogSync().catch(() => {});
  }

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    title: 'BOKK TV — IPTV & Cinéma',
    backgroundColor: '#0D0D0D',
    autoHideMenuBar: true,
    icon: getAppIconPath(),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      spellcheck: false,
    },
  });

  buildDesktopMenu();

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F11' && input.type === 'keyDown') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  // Ouvrir les liens externes (Wave, WhatsApp, etc.) dans le navigateur système
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(serverUrl)) {
      return { action: 'allow' };
    }
    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!targetUrl.startsWith(serverUrl) && !targetUrl.startsWith('https://accounts.google.com')) {
      event.preventDefault();
      shell.openExternal(targetUrl).catch(() => {});
    }
  });

  // Afficher dès dom-ready pour un lancement perçu instantané sans flash blanc
  let shown = false;
  const showOnce = () => {
    if (!shown && mainWindow && !mainWindow.isDestroyed()) {
      shown = true;
      mainWindow.show();
    }
  };
  mainWindow.webContents.once('dom-ready', showOnce);
  mainWindow.once('ready-to-show', showOnce);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  await mainWindow.loadURL(`${serverUrl}/`);
}

ipcMain.handle('desktop:navigate', async (_, mode) => {
  if (!mainWindow || !serverUrl) return false;
  if (mode === 'tv') {
    await mainWindow.loadURL(`${serverUrl}/tv/`);
  } else {
    await mainWindow.loadURL(`${serverUrl}/`);
  }
  return true;
});

ipcMain.handle('desktop:toggle-fullscreen', async () => {
  if (!mainWindow) return false;
  const next = !mainWindow.isFullScreen();
  mainWindow.setFullScreen(next);
  return next;
});

app.whenReady().then(() => {
  if (gotLock) {
    createMainWindow().catch((err) => {
      console.error('[BOKK TV Desktop] Erreur lancement:', err);
      app.quit();
    });
  }
});

app.on('window-all-closed', async () => {
  if (desktopServer) {
    await desktopServer.stop();
    desktopServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', async () => {
  if (desktopServer) {
    await desktopServer.stop();
    desktopServer = null;
  }
});
