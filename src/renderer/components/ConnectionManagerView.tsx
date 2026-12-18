import { useEffect, useState } from 'react';
import useTcpStore from '../useTcpStore';
import {
  MessageCircle,
  Plus,
  Trash2,
  Wifi,
  WifiOff,
  Settings,
  X,
  Globe,
  ChevronDown,
} from 'lucide-react';
import { FtpConfig } from '../../main/serverStore/types';
import { useTranslation } from 'react-i18next';
import './settings.css';

interface NewConnectionForm {
  name: string;
  host: string;
  port: string;
}

const ConnectionManagerView: React.FC = () => {
  const {
    connections,
    activeConnection,
    setActiveConnection,
    addConnection,
    removeConnection,
    connectToServer,
    disconnectFromServer,
  } = useTcpStore();
  const { t, i18n } = useTranslation();

  const [newConnection, setNewConnection] = useState<NewConnectionForm>({
    name: '',
    host: '',
    port: '',
  });

  const handleAddConnection = async () => {
    if (!newConnection.name || !newConnection.host || !newConnection.port) {
      return;
    }
    await addConnection(newConnection);
    setNewConnection({ name: '', host: '', port: '' });
  };

  const getStatusColor = (s: string) =>
    ({
      connected: 'text-green-500',
      connecting: 'text-blue-500',
      disconnected: 'text-gray-500',
      error: 'text-red-500',
    })[s] || 'text-gray-500';

  const getStatusIcon = (s: string) => {
    switch (s) {
      case 'connected':
        return <Wifi className="w-4 h-4" />;
      case 'connecting':
        return (
          <div className="w-4 h-4 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
        );
      default:
        return <WifiOff className="w-4 h-4" />;
    }
  };

  const setLang = (data: string) => {
    i18n.changeLanguage(data);
    localStorage.setItem('lang', JSON.stringify(data));
  };

  return (
    <div
      className="grid grid-cols-1 lg:grid-cols-1 gap-6"
      style={{ paddingTop: 20 }}
    >
      <div className="lg:col-span-2">
        <div className="bg-white rounded-lg shadow-sm p-6">
          <div className="language-select-wrapper">
            <Globe className="globe-icon" />
            <select
              value={i18n.language}
              onChange={(e) => setLang(e.target.value)}
              className="language-select"
            >
              <option value="en">English</option>
              <option value="cs">Čeština</option>
            </select>
            <ChevronDown className="chevron-icon" />
          </div>
        </div>
        <div className="bg-white rounded-lg shadow-sm p-6">
          <h2 className="text-xl font-semibold mb-4">
            {t('settings.addConnection.title')}
          </h2>
          <div className="space-y-4">
            {(['name', 'host', 'port'] as (keyof NewConnectionForm)[]).map(
              (field) => (
                <div key={field}>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    {t(`settings.addConnection.${field}`)}
                  </label>
                  <input
                    required
                    type={field === 'port' ? 'number' : 'text'}
                    value={newConnection[field]}
                    onChange={(e) =>
                      setNewConnection((nc) => ({
                        ...nc,
                        [field]: e.target.value,
                      }))
                    }
                    placeholder={
                      field === 'host'
                        ? 'e.g. 192.168.1.100'
                        : field === 'port'
                          ? '8080'
                          : 'Server Name'
                    }
                    className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              ),
            )}
            <button
              onClick={handleAddConnection}
              disabled={
                !newConnection.name ||
                !newConnection.host ||
                !newConnection.port
              }
              className="w-1/4 cursor-pointer px-4 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              <Plus className="w-4 h-4" />
              {t('settings.addConnection.add')}
            </button>
          </div>
        </div>
        <div
          style={{ marginTop: 10 }}
          className="bg-white rounded-lg pt-2 shadow-sm p-6"
        >
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-xl font-semibold">
              {t('settings.connectionList.title')} ({connections.length})
            </h2>
            <div className="flex items-center gap-4 text-sm text-gray-600">
              <span className="text-green-500">
                {t('settings.connectionList.online')}:{' '}
                {connections.filter((c) => c.status === 'connected').length}
              </span>
              <span className="text-red-500">
                {t('settings.connectionList.offline')}:{' '}
                {connections.filter((c) => c.status !== 'connected').length}
              </span>
            </div>
          </div>

          <div className="space-y-2 max-h-96 overflow-y-auto">
            {connections.map((conn) => (
              <div
                key={conn.id}
                onClick={() => setActiveConnection(conn.id)}
                className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                  activeConnection === conn.id
                    ? 'border-blue-500 bg-blue-50'
                    : 'border-gray-200 hover:border-gray-300'
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className={getStatusColor(conn.status)}>
                      {getStatusIcon(conn.status)}
                    </div>
                    <span className="font-medium">{conn.name}</span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeConnection(conn.id);
                    }}
                    className="text-red-500 hover:text-red-700 p-1"
                    title={t('settings.connectionList.remove')}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-sm text-gray-600 mb-2">
                  {conn.host}:{conn.port}
                </div>
                <div
                  style={{ justifyContent: 'end' }}
                  className="flex items-center"
                >
                  <div className="flex gap-2">
                    {conn.status === 'connected' ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          disconnectFromServer(conn.id);
                        }}
                        className="cursor-pointer px-2 py-1 text-xs bg-red-500 text-white rounded hover:bg-red-600"
                      >
                        {t('settings.connectionList.disconnect')}
                      </button>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          connectToServer(conn.id);
                        }}
                        disabled={conn.status === 'connecting'}
                        className="cursor-pointer px-2 py-1 text-xs bg-green-500 text-white rounded hover:bg-green-600 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {conn.status === 'connecting'
                          ? t('settings.connectionList.connecting')
                          : t('settings.connectionList.connect')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {connections.length === 0 && (
              <div className="text-center py-8 text-gray-500">
                <MessageCircle className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                <p> {t('settings.connectionList.noCamera1')}</p>
                <p className="text-sm mt-1">
                  {t('settings.connectionList.noCamera2')}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectionManagerView;
