import { FileText, RotateCcw, Settings, Wifi, WifiOff } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useTcpStore from '../../../useTcpStore';
import SettingsPasswordModal from '../../../components/SettingsPasswordModal';
import ReceivedDataModal from './ReceivedDataModal';
import './BottomSideControl.css';
import { useTranslation } from 'react-i18next';

export default function BottomSideControl() {
  const store = useTcpStore();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [showReceivedData, setShowReceivedData] = useState(false);

  const isConnected = store.connections.some(
    (c: any) => c.status === 'connected',
  );

  return (
    // Sits at the bottom of the sidebar's flex column: natural height, never
    // shrinking. A percentage height here would fight the flex-1 block above it.
    <div className="mt-4 border-t shrink-0 border-gray-200">
      <div className="bottom-controls pt-4 flex flex-col items-center justify-between mb-10">
        {isConnected ? (
          <button
            onClick={store.disconnectAll}
            className="w-full px-4 py-2 cursor-pointer bg-red-500 text-white rounded-md hover:bg-red-600 flex items-center justify-center gap-2 hover:scale-105 transition-all duration-200"
          >
            <WifiOff className="w-4 h-4" /> {t('home.bottomPanel.disconnected')}
          </button>
        ) : (
          <button
            onClick={() => {
              if (store.activeConnection) {
                store.connectToServer(store.activeConnection);
              }
            }}
            className="w-full px-4 py-2 cursor-pointer bg-green-500 text-white rounded-md hover:bg-green-600 flex items-center justify-center gap-2 hover:scale-105 transition-all duration-200"
          >
            <Wifi className="w-4 h-4" /> {t('home.bottomPanel.connected')}
          </button>
        )}

        {/* Clears the current scan and its validation. The imported plan is
            kept - it describes what should be scanned next, not this scan. */}
        <button
          type="button"
          onClick={store.resetState}
          disabled={store.messages.length === 0 && !store.validation}
          className="mt-2 w-full px-4 py-2 cursor-pointer bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300 flex items-center justify-center gap-2 hover:scale-105 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100"
        >
          <RotateCcw className="w-4 h-4" /> {t('home.bottomPanel.reset')}
        </button>

        <button
          type="button"
          onClick={() => setShowReceivedData(true)}
          className="mt-2 w-full px-4 py-2 cursor-pointer bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300 flex items-center justify-center gap-2 hover:scale-105 transition-all duration-200"
        >
          <FileText className="w-4 h-4" />{' '}
          {t('home.bottomPanel.receivedData', 'Received data')} (
          {store.receivedLog.length})
        </button>
      </div>
      <button
        onClick={() => setShowPasswordModal(true)}
        style={{ display: 'flex', width: '100%' }}
        className="btn-link"
      >
        <Settings />
        <span>{t('home.bottomPanel.settings')}</span>
      </button>
      {showReceivedData && (
        <ReceivedDataModal onClose={() => setShowReceivedData(false)} />
      )}
      {showPasswordModal && (
        <SettingsPasswordModal
          onSuccess={() => {
            setShowPasswordModal(false);
            navigate('/settings');
          }}
          onClose={() => setShowPasswordModal(false)}
        />
      )}
    </div>
  );
}
