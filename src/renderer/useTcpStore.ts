import { create } from 'zustand';
import { subscribeWithSelector } from 'zustand/middleware';
import { safeParseJSON } from '../main/utils/jsonParser';
import {
  DEFAULT_MARKER_PATTERN,
  DEFAULT_PLACE_CODE,
  GroupingMode,
  PlaceCodeSettings,
  groupCodes,
  keepPalletCodes,
  mergeCodeGroups,
  mergeSyncCodes,
  setMarkerPattern as applyMarkerPattern,
  setPalletPattern as applyPalletPattern,
  setPlaceCode as applyPlaceCode,
} from './utils/codeGroups';
import {
  ImportPlan,
  ValidationResult,
  parseImportPlan,
  validateAgainstPlan,
} from './utils/importPlan';

const newId = () =>
  Date.now().toString() + Math.random().toString(36).slice(2, 9);

// Apply the stored marker pattern before any packet is grouped. A stored
// pattern that no longer compiles falls back to the default rather than
// leaving grouping broken with no way to scan.
const initialMarkerPattern = (() => {
  const stored = localStorage.getItem('markerPattern');
  if (stored === null) return DEFAULT_MARKER_PATTERN;
  try {
    applyMarkerPattern(stored);
    return stored;
  } catch {
    localStorage.removeItem('markerPattern');
    return DEFAULT_MARKER_PATTERN;
  }
})();

// Same for the pallet pattern; one that no longer compiles falls back to
// keeping every code.
const initialPalletPattern = (() => {
  const stored = localStorage.getItem('palletPattern') ?? '';
  try {
    applyPalletPattern(stored);
    return stored;
  } catch {
    localStorage.removeItem('palletPattern');
    return '';
  }
})();

// Same for the place code settings; ones that no longer apply fall back to the
// defaults.
const initialPlaceCode = ((): PlaceCodeSettings => {
  const stored = localStorage.getItem('placeCode');
  if (stored === null) return DEFAULT_PLACE_CODE;
  try {
    const settings = JSON.parse(stored);
    applyPlaceCode(settings);
    return settings;
  } catch {
    localStorage.removeItem('placeCode');
    return DEFAULT_PLACE_CODE;
  }
})();

interface TcpConnection {
  id: string;
  remoteId?: string;
  name: string;
  host: string;
  port: number;
  status: string;
  lastConnected: string | null;
  messageCount: number;
  autoReconnect: boolean;
}

type Corners = {
  x: number;
  y: number;
};

type ContentBuild = {
  content: string;
  corners?: Corners[];
  // Position of the code in the scanned image. Used to assign each code to the
  // nearest positionCode marker in its packet by center.x (see mergeCodeGroups).
  center?: { x: number; y: number };
  // Sensor that read this code ("2", "3", ...). Grouping is done per source.
  source?: string;
  added: boolean;
};

export interface Message {
  id: string;
  connectionId: string;
  type: string;
  content: ContentBuild[];
  receivedTime: string;
  sendTime: string | null;
}

// A camera packet exactly as it arrived, for the received data log.
export interface ReceivedLogEntry {
  id: string;
  receivedTime: string;
  data: string;
  // Codes in the packet, or null when it isn't valid JSON (e.g. a packet split
  // across TCP chunks).
  codeCount: number | null;
}

// Packets kept in the received data log; older ones are dropped.
const RECEIVED_LOG_LIMIT = 50;

interface NewConnectionForm {
  name: string;
  host: string;
  port: string;
}

declare global {
  interface Window {
    hostStore: {
      getHosts: () => Promise<
        { id: string; name: string; host: string; port: string }[]
      >;
      getRegime: () => Promise<number[]>;
      addHost: (hostEntry: {
        id: string;
        name: string;
        host: string;
        port: string;
        auto: boolean;
      }) => Promise<void>;
      removeHost: (id: string) => Promise<boolean>;
      removeAllHosts: () => void;
      addRegime: (value: number) => Promise<number[]>;
      removeRegime: (value: number) => Promise<number[]>;
    };
    selectedHost: {
      getSelectedHost: () => Promise<string>;
      setSelectedHost: (host: string) => Promise<void>;
    };
  }
}

// Zustand Store
interface TcpStore {
  // State
  messageBuffers: Map<string, string>; // Buffer for each connection
  connections: TcpConnection[];
  messages: Message[];
  activeConnection: string | null;
  bridgeReady: boolean;
  currentView: 'connections' | 'messages' | 'activity';
  cameraBtnDisabled: boolean;

  // Expected content of the scan, loaded from a file (position;pallet rows),
  // and the result of comparing the latest scan against it.
  importPlan: ImportPlan | null;
  validation: ValidationResult | null;

  // How scanned codes are grouped, chosen in Settings (see utils/codeGroups).
  groupingMode: GroupingMode;

  // Regex a code must match to be a position, chosen in Settings. Used by the
  // 'position' grouping mode only.
  markerPattern: string;

  // Regex a pallet code must match to be saved, chosen in Settings; empty keeps
  // every code. Used by both grouping modes.
  palletPattern: string;

  // How place codes look and where their row number is, chosen in Settings.
  // Used by the 'sync' grouping mode only.
  placeCode: PlaceCodeSettings;

  // Last received camera packets, oldest first. Kept across a scan reset.
  receivedLog: ReceivedLogEntry[];

  // Actions
  updateConnection: (id: string, updates: Partial<TcpConnection>) => void;
  addConnection: (form: NewConnectionForm) => Promise<void>;
  removeConnection: (id: string) => void;
  removeAllConnections: () => void;

  setMessages: (messages: Message[]) => void;
  addMessage: (connId: string, type: Message['type'], content: string) => void;

  setActiveConnection: (id: string | null) => void;
  setBridgeReady: (ready: boolean) => void;

  connectToServer: (id: string) => Promise<void>;
  disconnectFromServer: (id: string) => void;
  connectAll: () => void;
  disconnectAll: () => void;

  sendMessage: (message: string) => void;
  sendDataMessage: () => Message | undefined;
  initializeConnections: () => Promise<void>;
  initializeDataListener: () => (() => void) | undefined;

  addContend: (value: string, increment: number) => void;
  updateContend: (value: boolean) => void;

  setCameraBtnDisabled: (value: boolean) => void;
  resetState: () => void;

  // Parses the file contents; throws ImportPlanError when it has no usable row.
  importPlanFromFile: (text: string, fileName: string) => ImportPlan;
  clearImportPlan: () => void;
  // Compares the latest scan against the imported plan. Returns null (and keeps
  // the previous result) when there is no plan or nothing has been scanned yet.
  runValidation: () => ValidationResult | null;
  clearValidation: () => void;
  // Persists the mode and resets the scan, whose codes were merged under the
  // previous mode.
  setGroupingMode: (mode: GroupingMode) => void;
  // Persists the pattern and resets the scan, whose codes were grouped under
  // the previous one. Throws when the pattern isn't valid regex; the previous
  // pattern then stays in force.
  setMarkerPattern: (pattern: string) => void;
  // Persists the pattern and resets the scan, whose codes were filtered by the
  // previous one. Throws when the pattern isn't valid regex.
  setPalletPattern: (pattern: string) => void;
  // Persists the settings and resets the scan, whose rows were named by the
  // previous ones. Throws when the pattern isn't valid regex or a number is out
  // of range; the previous settings then stay in force.
  setPlaceCode: (settings: PlaceCodeSettings) => void;
}

const useTcpStore = create<TcpStore>()(
  subscribeWithSelector((set, get) => ({
    // Initial State
    connections: [],
    messages: [],
    activeConnection: null,
    bridgeReady: false,
    currentView: 'connections',
    openAddModal: false,
    messageBuffers: new Map(),
    cameraBtnDisabled: false,
    importPlan: null,
    validation: null,
    groupingMode:
      localStorage.getItem('groupingMode') === 'sync' ? 'sync' : 'position',
    markerPattern: initialMarkerPattern,
    palletPattern: initialPalletPattern,
    placeCode: initialPlaceCode,
    receivedLog: [],

    resetState: () => {
      // The imported plan outlives a single scan (it describes what should be
      // scanned next), so only the scan and its result are cleared.
      set({
        cameraBtnDisabled: false,
        messages: [],
        validation: null,
      });
    },

    importPlanFromFile: (text, fileName) => {
      const plan = parseImportPlan(text, fileName);
      set({ importPlan: plan, validation: null });
      return plan;
    },

    clearImportPlan: () => set({ importPlan: null, validation: null }),

    runValidation: () => {
      const { importPlan, messages, groupingMode } = get();
      const latest = messages[messages.length - 1];
      if (!importPlan || !latest || latest.content.length === 0) return null;

      const validation = validateAgainstPlan(
        importPlan,
        groupCodes(latest.content, groupingMode),
      );
      set({ validation });
      return validation;
    },

    clearValidation: () => set({ validation: null }),

    setGroupingMode: (mode) => {
      localStorage.setItem('groupingMode', mode);
      set({ groupingMode: mode });
      get().resetState();
    },

    setMarkerPattern: (pattern) => {
      // Throws on an invalid pattern before anything is persisted.
      applyMarkerPattern(pattern);
      localStorage.setItem('markerPattern', pattern);
      set({ markerPattern: pattern });
      get().resetState();
    },

    setPalletPattern: (pattern) => {
      // Throws on an invalid pattern before anything is persisted.
      applyPalletPattern(pattern);
      localStorage.setItem('palletPattern', pattern);
      set({ palletPattern: pattern });
      get().resetState();
    },

    setPlaceCode: (settings) => {
      // Throws on invalid settings before anything is persisted.
      applyPlaceCode(settings);
      localStorage.setItem('placeCode', JSON.stringify(settings));
      set({ placeCode: settings });
      get().resetState();
    },
    updateConnection: (id, updates) =>
      set((state) => ({
        connections: state.connections.map((conn) =>
          conn.id === id ? { ...conn, ...updates } : conn,
        ),
      })),

    setCameraBtnDisabled: (value: boolean) => {
      set({ cameraBtnDisabled: value });
    },

    addConnection: async (form) => {
      const { connections, activeConnection } = get();
      const id = Date.now().toString() + Math.random().toString(36).slice(2, 9);

      if (!form.name || !form.host || !form.port) return;

      const conn: TcpConnection = {
        id,
        name: form.name,
        host: form.host,
        port: parseInt(form.port, 10),
        status: 'disconnected',
        lastConnected: null,
        messageCount: 0,
        autoReconnect: true,
      };

      try {
        await window.hostStore?.addHost({
          id,
          name: form.name,
          host: form.host,
          port: form.port,
          auto: true,
        });

        set({
          connections: [...connections, conn],
          activeConnection: !activeConnection ? conn.id : activeConnection,
        });
      } catch (error) {
        console.error('Failed to add connection:', error);
      }
    },

    removeConnection: (id) => {
      const { connections, activeConnection, disconnectFromServer } = get();

      // Disconnect first
      disconnectFromServer(id);

      // Remove from storage
      window.hostStore?.removeHost(id);

      // Update state
      const newConnections = connections.filter((c) => c.id !== id);
      set({
        connections: newConnections,
        messages: get().messages.filter((m) => m.connectionId !== id),
        activeConnection:
          activeConnection === id
            ? newConnections.length > 0
              ? newConnections[0].id
              : null
            : activeConnection,
      });
    },

    removeAllConnections: () => {
      const { disconnectAll } = get();
      disconnectAll();
      window.hostStore?.removeAllHosts();
      set({
        connections: [],
        messages: [],
        activeConnection: null,
      });
    },

    setMessages: (messages) => set({ messages }),

    addContend: (value: string, inc: number) => {
      set((state) => {
        if (!Array.isArray(state.messages) || state.messages.length === 0) {
          return {};
        }

        const updatedMessages = [...state.messages];
        const lastIndex = updatedMessages.length - 1;
        const lastMessage = updatedMessages[lastIndex];

        // This check is now actually useful
        if (!lastMessage) {
          return {};
        }

        const currentContent = Array.isArray(lastMessage.content)
          ? lastMessage.content
          : [];

        // Create a ContentBuild object from the string value
        const newContent: ContentBuild = {
          content: value,
          corners: undefined,
          added: true,
        };

        let arr = [];

        let i = 0;
        while (i < inc) {
          arr.push(newContent);
          i++;
        }

        updatedMessages[lastIndex] = {
          ...lastMessage,
          content: [...currentContent, ...arr],
        };

        return { messages: updatedMessages };
      });
    },

    updateContend: (value: boolean) => {
      set((state) => {
        if (!Array.isArray(state.messages) || state.messages.length === 0) {
          return {};
        }

        const updatedMessages = [...state.messages];
        const lastIndex = updatedMessages.length - 1;
        const lastMessage = updatedMessages[lastIndex];

        // This check is now actually useful
        if (!lastMessage) {
          return {};
        }

        updatedMessages[lastIndex] = {
          ...lastMessage,
          type: value ? 'OK' : 'NOK',
        };

        return { messages: updatedMessages };
      });
    },

    addMessage: async (connId, type, content: any) => {
      try {
        const json = await safeParseJSON(content);
        // Raw string when it isn't valid JSON, so broken packets show up too.
        console.log('Received from camera:', json ?? content);
        set((state) => ({
          receivedLog: [
            ...state.receivedLog.slice(-(RECEIVED_LOG_LIMIT - 1)),
            {
              id: newId(),
              receivedTime: new Date().toISOString(),
              data: String(content),
              codeCount: Array.isArray(json?.codes) ? json.codes.length : null,
            },
          ],
        }));
        const incoming: ContentBuild[] = Array.isArray(json?.codes)
          ? json.codes.map((group: any) => ({
              content: group.content,
              corners: group.corners,
              center: group.center,
              // Sensor index as a string ("2", "3", ...). Codes are grouped per
              // source since x coordinates aren't comparable across sensors.
              source: group.source,
              added: false,
            }))
          : [];

        set((state) => {
          const messages = [...state.messages];
          const last = messages[messages.length - 1];
          const merge =
            state.groupingMode === 'sync' ? mergeSyncCodes : mergeCodeGroups;
          // Pallet codes not matching the pallet pattern are never saved.
          const kept = keepPalletCodes(incoming, state.groupingMode);

          // Codes for the same positionCode arrive across multiple TCP packets.
          // Merge incoming codes into the current message so the accumulated
          // union of unique codes per positionCode is preserved instead of the
          // latest packet overwriting earlier ones.
          if (last && last.connectionId === connId) {
            messages[messages.length - 1] = {
              ...last,
              // New id so consumers memoizing on message identity recompute.
              id: newId(),
              type,
              content: merge(last.content, kept),
              receivedTime: new Date().toISOString(),
            };
            return { messages };
          }

          const message: Message = {
            id: newId(),
            connectionId: connId,
            type,
            content: merge([], kept),
            receivedTime: new Date().toISOString(),
            sendTime: null,
          };

          return { messages: [...messages, message] };
        });
      } catch (error) {
        console.error('Failed to parse message content as JSON:', error);
        get().sendMessage('||>trigger on\r\n');
      }
    },

    sendDataMessage: (): Message | undefined => {
      const state = get(); // use get() instead of set() callback for current state

      if (!Array.isArray(state.messages) || state.messages.length === 0) return;

      const updatedMessages = [...state.messages];
      const lastIndex = updatedMessages.length - 1;
      const lastMessage = updatedMessages[lastIndex];

      if (!lastMessage) return;

      updatedMessages[lastIndex] = {
        ...lastMessage,
        sendTime: new Date().toISOString(),
      };

      set({ messages: updatedMessages });

      return updatedMessages[lastIndex];
    },

    setActiveConnection: async (id) => {
      if (!id) return;
      await window.selectedHost.setSelectedHost(id);
      set({ activeConnection: id });
    },
    setBridgeReady: (ready) => set({ bridgeReady: ready }),

    connectToServer: async (id) => {
      get().disconnectAll();
      const { connections, updateConnection } = get();
      const conn = connections.find((c) => c.id === id);

      if (!conn || !window.tcpIp) return;

      updateConnection(id, { status: 'connecting' });

      try {
        const { connectionId: remoteId, status } = await window.tcpIp.connect(
          conn.host,
          conn.port,
        );

        updateConnection(id, {
          remoteId,
          status: status as any,
          lastConnected:
            status === 'connected'
              ? new Date().toISOString()
              : conn.lastConnected,
        });
      } catch (err: any) {
        updateConnection(id, { status: 'error' });
      }
    },

    disconnectFromServer: (id) => {
      const { connections, updateConnection } = get();
      const conn = connections.find((c) => c.id === id);

      if (!conn?.remoteId || !window.tcpIp) return;

      window.tcpIp.disconnect(conn.remoteId);
      updateConnection(id, { status: 'disconnected' });
    },

    connectAll: () => {
      const { connections, connectToServer } = get();
      connections.forEach((conn) => {
        if (conn.status === 'disconnected' && conn.autoReconnect) {
          connectToServer(conn.id);
        }
      });
    },

    disconnectAll: () => {
      const { connections, disconnectFromServer } = get();
      connections.forEach((conn) => {
        if (conn.status === 'connected' && conn.remoteId) {
          disconnectFromServer(conn.id);
        }
      });
    },

    sendMessage: (messageText) => {
      const { connections } = get();

      const conn = connections.find((c) => c.status === 'connected');
      if (
        !conn ||
        conn.status !== 'connected' ||
        !conn.remoteId ||
        !window.tcpIp
      )
        return;

      window.tcpIp.send(conn.remoteId, messageText.trim());
    },

    initializeConnections: async () => {
      try {
        const hosts = (await window.hostStore?.getHosts()) || [];
        const initialConnections = hosts.map((h) => ({
          id: h.id,
          name: h.name,
          host: h.host,
          port: parseInt(h.port, 10),
          status: 'disconnected',
          lastConnected: null,
          messageCount: 0,
          autoReconnect: true,
        }));
        set({ connections: initialConnections });
        set({ activeConnection: await window.selectedHost.getSelectedHost() });
        if (get().activeConnection) {
          get().connectToServer(await window.selectedHost.getSelectedHost());
        }
      } catch (error) {
        console.error('Failed to initialize connections:', error);
      }
    },

    initializeDataListener: () => {
      if (!window.tcpIp) return;

      const unsubscribe = window.tcpIp.onData((remoteId, data) => {
        const local = get().connections.find((c) => c.remoteId === remoteId);
        if (!local) return;

        if (data === '__disconnected__') {
          get().updateConnection(local.id, { status: 'disconnected' });
        } else {
          get().addMessage(local.id, 'received', data);
          get().updateConnection(local.id, {
            messageCount:
              (get().connections.find((c) => c.id === local.id)?.messageCount ||
                0) + 1,
          });
        }
      });

      return unsubscribe;
    },
  })),
);

export default useTcpStore;
