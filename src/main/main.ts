/* eslint global-require: off, no-console: off, promise/always-return: off */

/**
 * This module executes inside of electron's main process. You can start
 * electron renderer process from here and communicate with the other processes
 * through IPC.
 *
 * When running `npm run build` or `npm run build:main`, this file is compiled to
 * `./src/main.js` using webpack. This gives us some performance wins.
 */
import path from 'path';
import { app, BrowserWindow, shell, ipcMain, dialog, protocol } from 'electron';
import { autoUpdater } from 'electron-updater';
import log from 'electron-log';
import MenuBuilder from './menu';
import { resolveHtmlPath } from './util';
import * as fs from 'fs';
import { createConnection, Socket } from 'net';
const { v4: uuidv4 } = require('uuid');

import { FtpConfig, HostEntry } from './serverStore/types';

import { hostService } from './serverStore/services/hostService';
import { safeParseJSON } from './utils/jsonParser';


import dotenv from 'dotenv';
import { cleanupUtil } from './utils/clearData';
import { Rss } from 'lucide-react';
dotenv.config({ path: path.join(__dirname, '..', '..', '.env') });

log.transports.file.resolvePathFn = () =>
  path.join(app.getPath('userData'), 'logs/main.log');
log.transports.file.level = 'info';
log.transports.console.level = 'debug';

log.info('Application starting...');
// Type definitions for FTP server
interface FtpConnection {
  ip: string;
  socket: Socket;
}

interface FtpLoginData {
  connection: FtpConnection;
  username: string;
  password: string;
}

interface FtpLoginResponse {
  root: string;
  cwd?: string;
}

interface FtpServerEvents {
  login: (
    data: FtpLoginData,
    resolve: (response: FtpLoginResponse) => void,
    reject: (error: Error) => void,
  ) => void;
  'client-error': (data: {
    connection: FtpConnection;
    context: string;
    error: Error;
  }) => void;
  'uncaught-error': (error: Error) => void;
  STOR: (error: Error | null, filePath?: string) => void;
  RETR: (error: Error | null, filePath?: string) => void;
}

interface FtpServer {
  listen(): Promise<void>;
  close(): Promise<void>;
  on<K extends keyof FtpServerEvents>(
    event: K,
    listener: FtpServerEvents[K],
  ): void;
}

class AppUpdater {
  constructor() {
    log.transports.file.level = 'info';
    autoUpdater.logger = log;
    autoUpdater.checkForUpdatesAndNotify();
  }
}
let tcpClient: Socket | null = null;
let tcpConnectionInfo: { host: string; port: number } | null = null;

let currentImage: { data: string | null; name: string | null } = {
  data: null,
  name: null,
};
let currentSvg: { data: string | null; name: string | null } = {
  data: null,
  name: null,
};

let mainWindow: BrowserWindow | null = null;
let ftpServer: FtpServer | null = null;

// FTP Server response types
interface FtpServerResponse {
  success: boolean;
  message: string;
}

interface FtpServerStatus {
  running: boolean;
  config: FtpConfig | null;
  message?: string;
}

interface FtpLogEntry {
  type: 'info' | 'success' | 'error' | 'warning';
  message: string;
  timestamp: string;
}
let currentFtpConfig: FtpConfig;

let tempData: any;


function sendStatusToMainWindow(
  success: boolean,
  config: typeof currentFtpConfig | null,
  message: string,
): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    const timestamp = new Date().toISOString();

    // Send status
    mainWindow.webContents.send('ftp-status', {
      running: success,
      config: config,
      message: message,
    } as FtpServerStatus);

    // Send log entry
    mainWindow.webContents.send('ftp-log', {
      type: success ? 'success' : 'error',
      message: message,
      timestamp: timestamp,
    } as FtpLogEntry);
  }
}



// Existing IPC handlers with proper typing
ipcMain.on('ipc-example', async (event: Electron.IpcMainEvent, arg: any) => {
  const msgTemplate = (pingPong: string): string => `IPC test: ${pingPong}`;
  event.reply('ipc-example', msgTemplate('pong'));
});

if (process.env.NODE_ENV === 'production') {
  const sourceMapSupport = require('source-map-support');
  sourceMapSupport.install();
}

const isDebug: boolean =
  process.env.NODE_ENV === 'development' || process.env.DEBUG_PROD === 'true';

if (isDebug) {
  require('electron-debug').default();
}

const installExtensions = async (): Promise<any> => {
  const installer = require('electron-devtools-installer');
  const forceDownload: boolean = !!process.env.UPGRADE_EXTENSIONS;
  const extensions: string[] = ['REACT_DEVELOPER_TOOLS'];

  return installer
    .default(
      extensions.map((name: string) => installer[name]),
      forceDownload,
    )
    .catch(console.log);
};

const createWindow = async (): Promise<void> => {
  if (isDebug) {
    await installExtensions();
  }

  const RESOURCES_PATH: string = app.isPackaged
    ? path.join(process.resourcesPath, 'assets')
    : path.join(__dirname, '../../assets');

  const getAssetPath = (...paths: string[]): string => {
    return path.join(RESOURCES_PATH, ...paths);
  };

  mainWindow = new BrowserWindow({
    show: false,
    width: 1924,
    height: 1080,
    fullscreen: false,
    icon: getAssetPath('icon.png'),
    webPreferences: {
      preload: app.isPackaged
        ? path.join(__dirname, 'preload.js')
        : path.join(__dirname, '../../.erb/dll/preload.js'),
    },
  });

  mainWindow.loadURL(resolveHtmlPath('index.html'));

  mainWindow.on('ready-to-show', () => {
    if (!mainWindow) {
      log.error('"mainWindow" is not defined');
      throw new Error('"mainWindow" is not defined');
    }
    if (process.env.START_MINIMIZED) {
      mainWindow.minimize();
    } else {
      mainWindow.show();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    log.info('Main window closed');

  });

  const menuBuilder = new MenuBuilder(mainWindow);
  menuBuilder.buildMenu();

  // Open urls in the user's browser
  mainWindow.webContents.setWindowOpenHandler((edata) => {
    shell.openExternal(edata.url);
    return { action: 'deny' };
  });

  // Handle file open
  ipcMain.handle(
    'select-file',
    async (): Promise<{ path: string; content: string } | null> => {
      if (!mainWindow) {
        throw new Error('"mainWindow" is not defined');
      }
      const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
      });
      if (canceled) return null;
      const file = fs.readFileSync(filePaths[0], 'utf-8');
      return { path: filePaths[0], content: file };
    },
  );

  // Handle save destination
  ipcMain.handle('select-save-folder', async (): Promise<string | null> => {
    if (!mainWindow) {
      throw new Error('"mainWindow" is not defined');
    }
    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Save File As',
      defaultPath: 'output.txt',
    });
    return filePath || null;
  });

  // Remove this if your app does not use auto updates
  // eslint-disable-next-line
  new AppUpdater();
};

// Handle file write
ipcMain.handle(
  'save-file',
  async (
    _e: Electron.IpcMainInvokeEvent,
    { path, content }: { path: string; content: string },
  ): Promise<void> => {
    fs.writeFileSync(path, content, 'utf-8');
  },
);

const clients = new Map<string, Socket>();

function cleanupClient(id: string): void {
  const sock = clients.get(id);
  if (!sock) return;
  sock.removeAllListeners();
  sock.destroy();
  clients.delete(id);
}

function cleanupTcpClient(): void {
  if (tcpClient) {
    tcpClient.removeAllListeners();
    tcpClient.destroy();
    tcpClient = null;
    tcpConnectionInfo = null;
  }
}
// Handle new connections
ipcMain.handle(
  'tcp-connect',
  async (
    event: Electron.IpcMainInvokeEvent,
    { host, port }: { host: string; port: number },
  ): Promise<{ connectionId: string; status: string }> => {
    if (tcpClient) {
      log.info('Closing existing connection before creating new one');
      cleanupTcpClient();
    }
    const connectionId: string = uuidv4();
    return new Promise<{ connectionId: string; status: string }>(
      (resolve, reject) => {
        const client = createConnection({ host, port }, () => {
          clients.set(connectionId, client);
          log.log(`Connected to ${host}:${port} with ID ${connectionId}`);
          client.setEncoding('utf8');

          tcpClient = client;
          tcpConnectionInfo = { host, port };

          client.setEncoding('utf8');
          resolve({ connectionId, status: 'connected' });
        });

        client.once('error', (err: Error) => {
          log.error('Connection error:', err);
          cleanupClient(connectionId);
          reject(err);
        });

        client.on('data', async (buffer: Buffer) => {
          const data = buffer.toString();
          const jsonData = await safeParseJSON(data);

          if (jsonData && typeof jsonData === 'object' && 'codes' in jsonData) {
            tempData = jsonData.codes;
          }

          event.sender.send('tcp-data', { connectionId, data });
        });

        client.once('end', () => {
          log.log(`Disconnected from ${host}:${port} with ID ${connectionId}`);
          event.sender.send('tcp-data', {
            connectionId,
            data: '__disconnected__',
          });
          cleanupClient(connectionId);
        });
      },
    );
  },
);

ipcMain.handle(
  'tcp-send',
  async (
    _event: Electron.IpcMainInvokeEvent,
    { connectionId, data }: { connectionId: string; data: string },
  ): Promise<void> => {
    log.info('Attempting to send data');

    if (!tcpClient) {
      log.error('No active TCP connection');
      throw new Error('Not connected to any server');
    }

    if (tcpClient.destroyed) {
      log.error('TCP connection is destroyed');
      cleanupTcpClient();
      throw new Error('Connection is closed');
    }

    if (!tcpClient.writable) {
      log.error('TCP connection is not writable');
      throw new Error('Connection is not writable');
    }

    // Ensure CRLF line ending
    let message = data;
    if (!message.endsWith('\r\n')) {
      if (message.endsWith('\n')) {
        message = message.slice(0, -1) + '\r\n';
      } else {
        message = message + '\r\n';
      }
    }

    return new Promise((resolve, reject) => {
      tcpClient!.write(message, 'utf8', (err) => {
        if (err) {
          log.error('Write error:', err);
          reject(err);
        } else {
          log.info('Data sent successfully');
          resolve();
        }
      });
    });
  },
);

// Disconnect a specific connection
ipcMain.handle(
  'tcp-disconnect',
  (
    _event: Electron.IpcMainInvokeEvent,
    { connectionId }: { connectionId: string },
  ): void => {
    const client = clients.get(connectionId);
    if (client) {
      client.end();
      cleanupClient(connectionId);
    }
  },
);

ipcMain.handle('get-hosts', async (): Promise<HostEntry[]> => {
  const store = await hostService.getHosts();
  log.info('get-hosts', store);
  return store;
});


ipcMain.handle('get-selected-host', async (): Promise<any> => {
  const host = await hostService.getSelectedHost();
  log.info('get-selected-host', host);
  return host || null;
});

ipcMain.handle(
  'set-selected-host',
  async (event: Electron.IpcMainInvokeEvent, value: string): Promise<any> => {
    log.info('set-selected-host', value);
    await hostService.setSelectedHost(value);
  },
);



ipcMain.handle(
  'add-host',
  async (
    event: Electron.IpcMainInvokeEvent,
    hostEntry: HostEntry,
  ): Promise<void> => {
    log.info('add-host', hostEntry);
    await hostService.addHost(hostEntry);
  },
);

ipcMain.handle(
  'remove-host',
  async (
    event: Electron.IpcMainInvokeEvent,
    id: string,
  ): Promise<{ success: boolean; error?: string }> => {
    const success = await hostService.removeHost(id);
    if (!success) {
      return { success: false, error: 'Host not found' };
    }
    log.info('Host removed successfully');
    const updatedHosts = await hostService.getHosts();

    // Ensure we're sending serializable data
    const serializedHosts = JSON.parse(JSON.stringify(updatedHosts));

    BrowserWindow.getAllWindows().forEach((win: BrowserWindow) => {
      if (!win.isDestroyed()) {
        // Safety check
        win.webContents.send('hosts-updated', serializedHosts);
      }
    });

    return { success: true };
  },
);

ipcMain.on('remove-all-hosts', async (): Promise<void> => {
  await hostService.removeAllHosts();
});


app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app
  .whenReady()
  .then(() => {
    cleanupUtil.scheduleDailyCleanup();
  })
  .then(() => {
    protocol.registerFileProtocol('local-file', (request, callback) => {
      // Get the path from the URL, e.g., 'ftp-root/DM3816-A8EEF0-70.bmp'
      const url = request.url.replace('local-file://', '');

      // Construct the correct absolute path.
      // path.join(__dirname, '..', url) moves up one directory from
      // the 'src' folder to the project root, then appends 'ftp-root/DM3816-A8EEF0-70.bmp'.
      const filePath = path.join(__dirname, '..', url);

      callback({ path: filePath });
    });
    createWindow();

    app.on('activate', () => {
      // On macOS it's common to re-create a window in the app when the
      // dock icon is clicked and there are no other windows open.
      if (mainWindow === null) createWindow();
    });
  })
  .catch(console.log);

// Export types for use in other files
export type { FtpServerResponse, FtpServerStatus, FtpLogEntry };
