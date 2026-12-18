import { useTranslation } from 'react-i18next';
import logo from '../../../../../assets/logo.png';
import useTcpStore from '../../../useTcpStore';
import SyncStatus from './SyncStatus';

export default function StatusHeader() {
  const { t } = useTranslation();
  const store = useTcpStore();
  const activeCount = store.connections.filter(
    (c) => c.status === 'connected',
  ).length;

  return (
    <>
      <img
        style={{ width: '140px', height: '80px' }}
        className="logo-img  pb-4"
        src={logo}
        alt="Logo"
      />
      {/* Camera Status */}
      <div className="camera-status p-3">
        <p className="text-sm font-medium text-gray-700">
          {t('home.statusHeader.cameraConnected')}
        </p>
        <span
          className={`status-dot ${activeCount > 0 ? 'active' : 'inactive'}`}
        />
      </div>
      {/* FTP Status */}
      <div className="camera-status p-3">
        <p className="text-sm font-medium text-gray-700">
          {t('home.statusHeader.ftpConnected')}
        </p>
        <span
          className={`status-dot ${store.ftpConnected ? 'active' : 'inactive'}`}
        />
      </div>
      <SyncStatus />
    </>
  );
}
