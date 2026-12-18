// App.tsx
import { useEffect, useState, useCallback, useRef } from 'react';
import { Routes, Route } from 'react-router-dom';
import Home from './Screens/Home/home';
import Settings from './Screens/settings/settings';
import useTcpStore, { Message } from './useTcpStore';
import { FtpConfig } from '../main/serverStore/types';
import './App.css';
import Dashboard from './Screens/Dashboard/Dashboard';
import Login from './Screens/Login/Login';
import { toast } from 'react-toastify';
// Dev only: puts `mockScan` on the console for replaying canned scanner
// packets. The module attaches nothing unless NODE_ENV is development.
import './utils/mockScanData';

declare global {
  interface Window {
    authAPI: {
      login: (payload: {
        id: number;
        hashedId: string;
        stationKey?: string;
      }) => Promise<{ token: string }>;
      getToken: () => Promise<string>;
      setToken: (token: string) => Promise<void>;
      clearToken: () => Promise<void>;
      logout: () => Promise<{ success: boolean; error: string | null }>;
    };
    inboundAPI: {
      startInbound: (inboundId: number, token: string) => Promise<void>;
      setInboundId: (id: number) => Promise<void>;
      getInboundId: () => Promise<number>;
      finishInbound: (
        id: number,
      ) => Promise<{ success: boolean; error: string | null }>;
    };
    ftpAPI: {
      startFtp: () => Promise<boolean>;
      stopFtp: () => Promise<boolean>;
      isFtpRunning: () => Promise<boolean>;
      getFtpConfig: () => Promise<FtpConfig>;
      setFtpConfig: (config: FtpConfig) => Promise<void>;
      resetFtpConfig: () => Promise<void>;
      selectFolder: () => Promise<any>;
      onFtpConnected: (value: any) => Promise<void>;
    };
    tcpIp: {
      connect: (
        host: string,
        port: number,
      ) => Promise<{ connectionId: string; status: string }>;
      send: (connectionId: string, msg: string) => Promise<void>;
      disconnect: (connectionId: string) => Promise<void>;
      onData: (
        callback: (connectionId: string, data: string) => void,
      ) => () => void;
    };
    imageAPI: {
      loadImage: (
        imageName: string,
        tempStoreMainImg: boolean,
        data?: any,
      ) => Promise<string>;
    };
    APIs: {
      sendDataToApis: (message: Message) => Promise<{
        alensa: { success: boolean; error: null | string };
        supabase: { success: boolean; error: null | string };
      }>;
    };
  }
}

function App() {
  //:TODO: remove test default value
  const store = useTcpStore();

  const initializeConnections = useTcpStore(
    (state) => state.initializeConnections,
  );
  const initializeDataListener = useTcpStore(
    (state) => state.initializeDataListener,
  );
  const setBridgeReady = useTcpStore((state) => state.setBridgeReady);

  useEffect(() => {
    if (window.tcpIp) {
      setBridgeReady(true);
      initializeConnections();
      const unsubscribe = initializeDataListener();
      if (store.activeConnection) {
        store.connectToServer(store.activeConnection);
      }
      return unsubscribe;
    }
  }, []);

  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/settings" element={<Settings />} />
    </Routes>
  );
}

export default App;
