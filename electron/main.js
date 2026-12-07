const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');

const fs = require('fs');
const {
  assertPathInsideRoot,
  assertPathEqualsRoot,
  normalizePathForCompare,
} = require('./fsJail');

let mainWindow;
let previewWindow = null;
let isManualUpdateCheck = false;
// Last directory chosen via the native folder dialog. Required to change the invoices root
// after the first bootstrap so the renderer cannot point the jail at an arbitrary path.
let lastSelectedFolderPath = null;
let lastSelectedFolderAt = 0;
const SELECTED_FOLDER_TTL_MS = 2 * 60 * 1000;

function takeValidSelectedFolder(candidatePath) {
  if (!lastSelectedFolderPath) return false;
  if (Date.now() - lastSelectedFolderAt > SELECTED_FOLDER_TTL_MS) {
    lastSelectedFolderPath = null;
    lastSelectedFolderAt = 0;
    return false;
  }
  if (normalizePathForCompare(candidatePath) !== normalizePathForCompare(lastSelectedFolderPath)) {
    return false;
  }
  lastSelectedFolderPath = null;
  lastSelectedFolderAt = 0;
  return true;
}

function getConfiguredInvoicesRoot() {
  const settings = readLocalSettings();
  const root = settings.root_folder_path;
  if (!root || typeof root !== 'string') return null;
  return path.resolve(root);
}

function getPreviousInvoicesRoot() {
  const settings = readLocalSettings();
  const root = settings.previous_root_folder_path;
  if (!root || typeof root !== 'string') return null;
  return path.resolve(root);
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
}

function getLocalSettingsPath() {
  return path.join(app.getPath('userData'), 'local-settings.json');
}

function readLocalSettings() {
  try {
    const filePath = getLocalSettingsPath();
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    }
  } catch (err) {
    console.error('Error reading local settings:', err);
  }
  return {};
}

function writeLocalSettings(settings) {
  try {
    const filePath = getLocalSettingsPath();
    fs.writeFileSync(filePath, JSON.stringify(settings, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing local settings:', err);
  }
}

autoUpdater.autoDownload = false;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.allowPrerelease = false;
autoUpdater.allowDowngrade = false;

// GitHub token voor toegang tot releases (ook voor private repos)
// De token wordt ingeladen vanuit een .env bestand tijdens build
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

// Stel de update feed URL expliciet in
const feedConfig = {
  provider: 'github',
  owner: 'Yovadi',
  repo: 'FactuurTool',
  releaseType: 'release',
  vPrefixedTagName: true
};

// Voeg token toe als deze beschikbaar is
if (GITHUB_TOKEN) {
  feedConfig.token = GITHUB_TOKEN;
  feedConfig.private = true;
  console.log('Auto-updater: Using GitHub token for private repository access');
} else {
  feedConfig.private = false;
  console.log('Auto-updater: No GitHub token found, assuming public repository');
}

autoUpdater.setFeedURL(feedConfig);

// Logging voor debugging
try {
  autoUpdater.logger = require('electron-log');
  autoUpdater.logger.transports.file.level = 'info';
  console.log('electron-log enabled for auto-updater');
} catch (err) {
  console.log('electron-log not available, using console logging');
  autoUpdater.logger = console;
}

console.log('App version:', app.getVersion());
console.log('App path:', app.getAppPath());

function createWindow() {
  const { screen } = require('electron');
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width, height } = primaryDisplay.workAreaSize;

  mainWindow = new BrowserWindow({
    width: width,
    height: height,
    minWidth: 1200,
    minHeight: 700,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      enableRemoteModule: false,
      sandbox: false
    },
    icon: path.join(__dirname, '../public/Logo.png'),
    title: 'HAL5 Overloon - Facturatie Manager',
    show: false
  });

  mainWindow.maximize();
  mainWindow.show();

  const isDev = process.env.NODE_ENV === 'development';

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error('Failed to load:', errorCode, errorDescription, validatedURL);
    if (isDev) {
      try { mainWindow.webContents.openDevTools({ mode: 'detach' }); } catch (_) {}
    }
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.error('Renderer process gone:', details);
    if (isDev) {
      try { mainWindow.webContents.openDevTools({ mode: 'detach' }); } catch (_) {}
    }
  });

  mainWindow.webContents.on('preload-error', (event, preloadPath, error) => {
    console.error('Preload error at', preloadPath, error);
  });

  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
    console.log(`Console [${level}]:`, message);
  });

  // Keyboard shortcut to open DevTools (F12 or Ctrl+Shift+I)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F12' || (input.control && input.shift && input.key.toLowerCase() === 'i')) {
      if (isDev && input.type === 'keyDown') {
        mainWindow.webContents.toggleDevTools();
      }
      event.preventDefault();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('send-email-with-pdf', async (event, pdfBuffer, to, subject, body, fileName, logoPath) => {
  const fs = require('fs');
  const os = require('os');
  const tempDir = os.tmpdir();
  const sanitizedFileName = (fileName || `invoice-${Date.now()}`).replace(/[<>:"/\\|?*]/g, '_');
  const tempFilePath = path.join(tempDir, sanitizedFileName + '.pdf');
  let payloadPath = null;
  let psScriptPath = null;

  const unlinkBestEffort = (filePath) => {
    if (!filePath) return;
    try {
      fs.unlinkSync(filePath);
    } catch (err) {
      if (err && err.code !== 'ENOENT') {
        console.error('Error deleting temp file:', filePath, err);
      }
    }
  };

  const scheduleCleanup = (delayMs, paths) => {
    setTimeout(() => {
      for (const filePath of paths) unlinkBestEffort(filePath);
    }, delayMs);
  };

  try {
    fs.writeFileSync(tempFilePath, Buffer.from(pdfBuffer));

    if (process.platform === 'win32') {
      try {
        const { execFileSync } = require('child_process');

        // Never interpolate untrusted mail fields into PowerShell source.
        // Pass JSON via a temp file and bind properties from ConvertFrom-Json.
        payloadPath = path.join(tempDir, `outlook-payload-${Date.now()}.json`);
        fs.writeFileSync(
          payloadPath,
          JSON.stringify({
            to: String(to || ''),
            subject: String(subject || ''),
            body: String(body || ''),
            attachment: tempFilePath,
          }),
          'utf8'
        );

        const psScript = [
          '$ErrorActionPreference = "Stop"',
          `$payload = Get-Content -LiteralPath ${JSON.stringify(payloadPath)} -Raw -Encoding UTF8 | ConvertFrom-Json`,
          '$outlook = New-Object -ComObject Outlook.Application',
          '$mail = $outlook.CreateItem(0)',
          '$mail.To = [string]$payload.to',
          '$mail.Subject = [string]$payload.subject',
          '$mail.Body = [string]$payload.body',
          '$mail.Attachments.Add([string]$payload.attachment) | Out-Null',
          '$mail.Display()',
        ].join('\r\n');

        psScriptPath = path.join(tempDir, `outlook-script-${Date.now()}.ps1`);
        fs.writeFileSync(psScriptPath, psScript, 'utf8');

        execFileSync(
          'powershell.exe',
          ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScriptPath],
          { windowsHide: true }
        );

        // PDF may still be held by Outlook briefly; payload/script can go immediately.
        unlinkBestEffort(payloadPath);
        unlinkBestEffort(psScriptPath);
        payloadPath = null;
        psScriptPath = null;
        scheduleCleanup(30000, [tempFilePath]);

        return { success: true };
      } catch (comError) {
        console.error('COM Automation failed, falling back to mailto:', comError);

        const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
        await shell.openExternal(mailtoUrl);

        scheduleCleanup(10000, [tempFilePath]);
        return { success: true, warning: 'PDF niet automatisch bijgevoegd. Voeg handmatig toe.' };
      } finally {
        // Always scrub mail payload + script, even if PDF unlink fails or COM falls back.
        unlinkBestEffort(payloadPath);
        unlinkBestEffort(psScriptPath);
        payloadPath = null;
        psScriptPath = null;
      }
    } else {
      const mailtoUrl = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      await shell.openExternal(mailtoUrl);

      scheduleCleanup(10000, [tempFilePath]);
      return { success: true, warning: 'PDF niet automatisch bijgevoegd. Voeg handmatig toe.' };
    }
  } catch (error) {
    console.error('Error opening email client:', error);
    unlinkBestEffort(payloadPath);
    unlinkBestEffort(psScriptPath);
    unlinkBestEffort(tempFilePath);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('select-folder', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openDirectory']
    });

    if (result.canceled) {
      lastSelectedFolderPath = null;
      lastSelectedFolderAt = 0;
      return { success: false, canceled: true };
    }

    const selected = path.resolve(result.filePaths[0]);
    lastSelectedFolderPath = selected;
    lastSelectedFolderAt = Date.now();
    return { success: true, path: selected };
  } catch (error) {
    console.error('Error selecting folder:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('create-tenant-folder', async (event, rootPath, tenantName, category) => {
  try {
    if (!tenantName) {
      return { success: false, error: 'Root path en tenant naam zijn verplicht' };
    }

    const invoicesRoot = getConfiguredInvoicesRoot();
    const rootCheck = assertPathEqualsRoot(rootPath, invoicesRoot, 'Root path');
    if (!rootCheck.ok) {
      return { success: false, error: rootCheck.error };
    }

    const sanitizedName = tenantName.replace(/[<>:"/\\|?*]/g, '_');
    const categoryFolder = category || 'Huurders';
    const tenantFolderPath = path.join(rootCheck.path, categoryFolder, sanitizedName);

    const tenantCheck = assertPathInsideRoot(tenantFolderPath, invoicesRoot, 'Tenantmap');
    if (!tenantCheck.ok) {
      return { success: false, error: tenantCheck.error };
    }

    const subFolders = categoryFolder === 'Externe huurders'
      ? ['1. Facturen', '2. Credit facturen', '3. Overige']
      : ['1. Huurcontract', '2. Facturen', '3. Credit facturen', '4. Overige'];
    for (const sub of subFolders) {
      const subPath = path.join(tenantCheck.path, sub);
      if (!fs.existsSync(subPath)) {
        fs.mkdirSync(subPath, { recursive: true });
      }
    }

    return { success: true, path: tenantCheck.path };
  } catch (error) {
    console.error('Error creating tenant folder:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('save-pdf', async (event, pdfBuffer, folderPath, fileName) => {
  try {
    if (!folderPath || !fileName) {
      return { success: false, error: 'Folder path en bestandsnaam zijn verplicht' };
    }

    if (!pdfBuffer) {
      return { success: false, error: 'PDF buffer is leeg' };
    }

    const invoicesRoot = getConfiguredInvoicesRoot();
    const folderCheck = assertPathInsideRoot(folderPath, invoicesRoot, 'Folder path');
    if (!folderCheck.ok) {
      return { success: false, error: folderCheck.error };
    }

    const buffer = Buffer.from(pdfBuffer);
    if (buffer.length === 0) {
      return { success: false, error: 'PDF buffer is 0 bytes' };
    }

    const sanitizedFileName = fileName.replace(/[<>:"/\\|?*]/g, '_');
    const filePath = path.join(folderCheck.path, sanitizedFileName);
    const fileCheck = assertPathInsideRoot(filePath, invoicesRoot, 'Bestandspad');
    if (!fileCheck.ok) {
      return { success: false, error: fileCheck.error };
    }

    console.log(`[save-pdf] Saving ${sanitizedFileName} (${buffer.length} bytes) to ${folderCheck.path}`);

    if (!fs.existsSync(folderCheck.path)) {
      fs.mkdirSync(folderCheck.path, { recursive: true });
    }

    fs.writeFileSync(fileCheck.path, buffer);

    console.log(`[save-pdf] Successfully saved: ${fileCheck.path}`);
    return { success: true, path: fileCheck.path };
  } catch (error) {
    console.error('[save-pdf] Error saving PDF:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('rename-folder', async (event, oldPath, newPath) => {
  try {
    if (!oldPath || !newPath) {
      return { success: false, error: 'Oud en nieuw pad zijn verplicht' };
    }

    const invoicesRoot = getConfiguredInvoicesRoot();
    const oldCheck = assertPathInsideRoot(oldPath, invoicesRoot, 'Oud pad');
    if (!oldCheck.ok) {
      return { success: false, error: oldCheck.error };
    }

    const newCheck = assertPathInsideRoot(newPath, invoicesRoot, 'Nieuw pad');
    if (!newCheck.ok) {
      return { success: false, error: newCheck.error };
    }

    if (!fs.existsSync(oldCheck.path)) {
      return { success: false, error: 'Bronmap bestaat niet', notFound: true };
    }

    if (fs.existsSync(newCheck.path)) {
      return { success: false, error: 'Doelmap bestaat al' };
    }

    const targetParent = path.dirname(newCheck.path);
    const parentCheck = assertPathInsideRoot(targetParent, invoicesRoot, 'Doelmap');
    if (!parentCheck.ok) {
      return { success: false, error: parentCheck.error };
    }

    if (!fs.existsSync(parentCheck.path)) {
      fs.mkdirSync(parentCheck.path, { recursive: true });
    }

    fs.renameSync(oldCheck.path, newCheck.path);
    return { success: true, path: newCheck.path };
  } catch (error) {
    console.error('Error renaming folder:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('move-all-folders', async (event, oldRootPath, newRootPath) => {
  try {
    if (!oldRootPath || !newRootPath) {
      return { success: false, error: 'Oud en nieuw rootpad zijn verplicht' };
    }

    const invoicesRoot = getConfiguredInvoicesRoot();
    const previousRoot = getPreviousInvoicesRoot();

    const newCheck = assertPathEqualsRoot(newRootPath, invoicesRoot, 'Nieuw rootpad');
    if (!newCheck.ok) {
      return { success: false, error: newCheck.error };
    }

    if (!previousRoot) {
      return { success: false, error: 'Geen vorige facturenmap bekend voor verplaatsing' };
    }

    const oldCheck = assertPathEqualsRoot(oldRootPath, previousRoot, 'Oud rootpad');
    if (!oldCheck.ok) {
      return { success: false, error: oldCheck.error };
    }

    if (!fs.existsSync(oldCheck.path)) {
      return { success: false, error: 'Oud rootpad bestaat niet', notFound: true };
    }

    if (!fs.existsSync(newCheck.path)) {
      fs.mkdirSync(newCheck.path, { recursive: true });
    }

    const entries = fs.readdirSync(oldCheck.path, { withFileTypes: true });
    const moved = [];
    const failed = [];

    for (const entry of entries) {
      if (entry.isDirectory()) {
        const srcPath = path.join(oldCheck.path, entry.name);
        const destPath = path.join(newCheck.path, entry.name);

        try {
          if (!fs.existsSync(destPath)) {
            fs.renameSync(srcPath, destPath);
            moved.push(entry.name);
          } else {
            failed.push({ name: entry.name, error: 'Doelmap bestaat al' });
          }
        } catch (moveErr) {
          failed.push({ name: entry.name, error: moveErr.message });
        }
      }
    }

    return { success: true, moved, failed };
  } catch (error) {
    console.error('Error moving folders:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('get-local-setting', async (event, key) => {
  try {
    const settings = readLocalSettings();
    return { success: true, value: settings[key] ?? null };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('set-local-setting', async (event, key, value) => {
  try {
    if (typeof key !== 'string' || !key) {
      return { success: false, error: 'Ongeldige sleutel' };
    }

    const settings = readLocalSettings();

    if (key === 'root_folder_path') {
      const next = typeof value === 'string' ? value.trim() : '';
      if (!next) {
        return { success: false, error: 'Facturenmap wissen via IPC is niet toegestaan' };
      }

      const resolvedNext = path.resolve(next);
      const prev = typeof settings.root_folder_path === 'string' ? settings.root_folder_path.trim() : '';
      const isBootstrap = !prev;
      const matchesCurrent =
        !!prev && normalizePathForCompare(prev) === normalizePathForCompare(resolvedNext);
      // Consumes a fresh dialog selection (TTL) so a stale Bladeren path cannot retarget later.
      const matchesDialog = takeValidSelectedFolder(resolvedNext);

      // After the first bootstrap, only the native folder dialog (or a no-op set of the
      // current root) may change the jail root. That stops XSS from retargeting the jail
      // or forging previous_root_folder_path for move-all-folders.
      if (!isBootstrap && !matchesCurrent && !matchesDialog) {
        return {
          success: false,
          error: 'Facturenmap mag alleen via de mapkiezer worden gewijzigd',
        };
      }

      if (
        prev &&
        matchesDialog &&
        normalizePathForCompare(prev) !== normalizePathForCompare(resolvedNext)
      ) {
        settings.previous_root_folder_path = path.resolve(prev);
      }

      settings.root_folder_path = resolvedNext;
    } else if (key === 'previous_root_folder_path') {
      // Only main-process root changes may update the move allowlist.
      return { success: false, error: 'Sleutel is niet schrijfbaar via IPC' };
    } else {
      settings[key] = value;
    }

    writeLocalSettings(settings);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('list-invoices-on-disk', async (event, rootPath) => {
  try {
    const invoicesRoot = getConfiguredInvoicesRoot();
    const rootCheck = assertPathEqualsRoot(rootPath, invoicesRoot, 'Root path');
    if (!rootCheck.ok) {
      return { success: false, error: rootCheck.error };
    }

    if (!fs.existsSync(rootCheck.path)) {
      return { success: true, files: [] };
    }

    const files = [];

    const scanDirectory = (dirPath, depth, context) => {
      if (depth > 5) return;
      let entries;
      try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        const fullPath = path.join(dirPath, entry.name);

        if (entry.isDirectory()) {
          const newContext = { ...context };
          if (depth === 0) newContext.category = entry.name;
          else if (depth === 1) newContext.tenantFolder = entry.name;
          else if (depth === 2) newContext.subFolder = entry.name;
          scanDirectory(fullPath, depth + 1, newContext);
        } else if (entry.name.toLowerCase().endsWith('.pdf')) {
          files.push({
            category: context.category || '',
            tenantFolder: context.tenantFolder || '',
            subFolder: context.subFolder || '',
            fileName: entry.name,
          });
        }
      }
    };

    scanDirectory(rootCheck.path, 0, {});

    return { success: true, files };
  } catch (error) {
    console.error('Error listing invoices on disk:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('get-app-version', () => {
  return app.getVersion();
});

ipcMain.handle('get-logo-base64', () => {
  try {
    const fs = require('fs');
    const isDev = process.env.NODE_ENV === 'development';

    let logoPath;
    if (isDev) {
      logoPath = path.join(__dirname, '../public/Logo.png');
    } else {
      const possiblePaths = [
        path.join(__dirname, '../public/Logo.png'),
        path.join(process.resourcesPath, 'public/Logo.png'),
        path.join(process.resourcesPath, 'app/public/Logo.png'),
        path.join(app.getAppPath(), 'public/Logo.png')
      ];

      for (const p of possiblePaths) {
        if (fs.existsSync(p)) {
          logoPath = p;
          console.log('Logo found at:', p);
          break;
        }
      }
    }

    if (logoPath && fs.existsSync(logoPath)) {
      const logoBuffer = fs.readFileSync(logoPath);
      const base64 = logoBuffer.toString('base64');
      return `data:image/png;base64,${base64}`;
    }

    console.error('Logo file not found in any expected location');
    return null;
  } catch (error) {
    console.error('Error loading logo:', error);
    return null;
  }
});

ipcMain.handle('check-for-updates', async () => {
  try {
    if (process.env.NODE_ENV === 'development') {
      return {
        success: false,
        message: 'Update check is uitgeschakeld in development modus'
      };
    }

    isManualUpdateCheck = true;

    console.log('=== MANUAL UPDATE CHECK ===');
    console.log('Current version:', app.getVersion());
    console.log('Feed URL:', JSON.stringify(autoUpdater.getFeedURL(), null, 2));
    console.log('Is app packaged?', app.isPackaged);
    console.log('App path:', app.getAppPath());
    console.log('Checking URL: https://github.com/Yovadi/FactuurTool/releases/latest');
    console.log('Auto-download:', autoUpdater.autoDownload);
    console.log('Allow prerelease:', autoUpdater.allowPrerelease);
    console.log('Allow downgrade:', autoUpdater.allowDowngrade);

    const result = await autoUpdater.checkForUpdates();
    console.log('Update check result:', JSON.stringify(result, null, 2));

    if (result && result.updateInfo) {
      console.log('Available version:', result.updateInfo.version);
      console.log('Current version (parsed):', app.getVersion());

      const semver = require('electron-updater').semver;
      const currentV = app.getVersion();
      const availableV = result.updateInfo.version;
      console.log('Version comparison:', {
        current: currentV,
        available: availableV,
        isNewer: semver.gt(availableV, currentV)
      });
    }

    setTimeout(() => {
      isManualUpdateCheck = false;
    }, 3000);

    return {
      success: true,
      message: 'Update check gestart',
      updateInfo: result?.updateInfo,
      currentVersion: app.getVersion(),
      isPackaged: app.isPackaged
    };
  } catch (error) {
    isManualUpdateCheck = false;

    console.error('Error checking for updates:', error);
    console.error('Error stack:', error.stack);

    if (error.message && error.message.includes('404')) {
      return {
        success: false,
        message: 'Er zijn momenteel geen updates beschikbaar. U gebruikt al de nieuwste versie.',
        currentVersion: app.getVersion()
      };
    }

    return {
      success: false,
      message: `Kon niet checken voor updates: ${error.message}`,
      currentVersion: app.getVersion(),
      error: error.message
    };
  }
});

ipcMain.handle('download-update', async () => {
  try {
    await autoUpdater.downloadUpdate();
    return { success: true };
  } catch (error) {
    console.error('Error downloading update:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('install-update', () => {
  try {
    autoUpdater.quitAndInstall(false, true);
    return { success: true };
  } catch (error) {
    console.error('Error installing update:', error);
    return { success: false, error: error.message };
  }
});

autoUpdater.on('update-available', (info) => {
  console.log('Update available:', JSON.stringify(info, null, 2));

  if (mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('update-available', {
      currentVersion: app.getVersion(),
      newVersion: info.version
    });
  }
});

autoUpdater.on('update-not-available', (info) => {
  console.log('=== NO UPDATE AVAILABLE ===');
  console.log('Current version:', app.getVersion());
  console.log('Latest available version:', info?.version);
  console.log('Update info:', JSON.stringify(info, null, 2));

  if (isManualUpdateCheck && mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('update-not-available', {
      currentVersion: app.getVersion()
    });
  }
});

autoUpdater.on('error', (err) => {
  console.error('=== UPDATE ERROR ===');
  console.error('Error message:', err.message);
  console.error('Error stack:', err.stack);
  console.error('Error code:', err.code);
  console.error('Error name:', err.name);
  console.error('Full error:', JSON.stringify(err, Object.getOwnPropertyNames(err), 2));

  if (isManualUpdateCheck && mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('update-error', {
      error: err.message
    });
  }
});

autoUpdater.on('checking-for-update', () => {
  console.log('=== CHECKING FOR UPDATE ===');
  console.log('Current version:', app.getVersion());
  console.log('Repository:', 'https://github.com/Yovadi/FactuurTool');
});

autoUpdater.on('download-progress', (progressObj) => {
  console.log(`Download progress: ${Math.round(progressObj.percent)}%`);

  if (mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('download-progress', {
      percent: progressObj.percent
    });
  }
});

autoUpdater.on('update-downloaded', () => {
  if (mainWindow && mainWindow.webContents) {
    mainWindow.webContents.send('update-downloaded', {});
  }
});

function checkForUpdates() {
  if (process.env.NODE_ENV !== 'development') {
    console.log('=== Update Check Started ===');
    console.log('Current version:', app.getVersion());
    console.log('Update feed URL:', autoUpdater.getFeedURL());

    autoUpdater.checkForUpdates()
      .then(result => {
        console.log('Update check completed:', JSON.stringify(result, null, 2));
      })
      .catch(err => {
        if (err.message && err.message.includes('404')) {
          console.log('No updates available on GitHub (404). This is normal if no releases are published yet.');
        } else {
          console.error('Error checking for updates:', err.message);
        }
      });
  } else {
    console.log('Skipping update check in development mode');
  }
}

// Periodiek checken voor updates (elk uur)
function startPeriodicUpdateCheck() {
  if (process.env.NODE_ENV !== 'development') {
    setInterval(() => {
      console.log('Periodic update check...');
      autoUpdater.checkForUpdates().catch(err => {
        if (err.message && err.message.includes('404')) {
          console.log('No updates available (404).');
        } else {
          console.error('Error in periodic update check:', err.message);
        }
      });
    }, 60 * 60 * 1000); // Elk uur
  }
}

function createPreviewWindow() {
  const { screen } = require('electron');
  const displays = screen.getAllDisplays();
  const primaryDisplay = screen.getPrimaryDisplay();

  let targetDisplay = displays.length > 1
    ? displays.find(d => d.id !== primaryDisplay.id) || primaryDisplay
    : primaryDisplay;

  previewWindow = new BrowserWindow({
    x: targetDisplay.bounds.x + 50,
    y: targetDisplay.bounds.y + 50,
    width: Math.min(1200, targetDisplay.workAreaSize.width - 100),
    height: Math.min(900, targetDisplay.workAreaSize.height - 100),
    minWidth: 600,
    minHeight: 400,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      enableRemoteModule: false,
      sandbox: false,
      plugins: true
    },
    icon: path.join(__dirname, '../public/Logo.png'),
    title: 'HAL5 - Preview',
    show: false,
    frame: true,
    autoHideMenuBar: true
  });

  const isDev = process.env.NODE_ENV === 'development';

  if (isDev) {
    previewWindow.loadURL('http://localhost:5173/preview.html');
  } else {
    previewWindow.loadFile(path.join(__dirname, '../dist/preview.html'));
  }

  previewWindow.once('ready-to-show', () => {
    previewWindow.show();
  });

  previewWindow.on('closed', () => {
    previewWindow = null;
  });

  return previewWindow;
}

ipcMain.handle('preview-action', async (event, action, data) => {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('preview-action', action, data);
      return { success: true };
    }
    return { success: false, error: 'Main window not available' };
  } catch (error) {
    console.error('Error forwarding preview action:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('open-preview-window', async (event, previewData) => {
  try {
    if (!previewWindow || previewWindow.isDestroyed()) {
      createPreviewWindow();
      previewWindow.webContents.once('did-finish-load', () => {
        previewWindow.webContents.send('preview-data', previewData);
      });
    } else {
      previewWindow.webContents.send('preview-data', previewData);
      previewWindow.focus();
    }
    return { success: true };
  } catch (error) {
    console.error('Error opening preview window:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('close-preview-window', async () => {
  try {
    if (previewWindow && !previewWindow.isDestroyed()) {
      previewWindow.close();
      previewWindow = null;
    }
    return { success: true };
  } catch (error) {
    console.error('Error closing preview window:', error);
    return { success: false, error: error.message };
  }
});

if (gotSingleInstanceLock) app.whenReady().then(() => {
  createWindow();

  setTimeout(() => {
    checkForUpdates();
    startPeriodicUpdateCheck();
  }, 3000);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
