import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useTcpStore from '../../../useTcpStore';

type Props = {
  onClose: () => void;
};

// Camera packets exactly as they arrived, newest first. Production builds have
// no DevTools, so this is where the raw data can be checked.
export default function ReceivedDataModal({ onClose }: Props) {
  const { t } = useTranslation();
  const receivedLog = useTcpStore((state) => state.receivedLog);
  const entries = [...receivedLog].reverse();

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
          <span className="text-lg font-semibold text-gray-800">
            {t('home.receivedData.title', 'Received data')}
          </span>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-800 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-3">
          {entries.length === 0 ? (
            <p className="text-sm text-gray-400 text-center py-8">
              {t('home.receivedData.empty', 'Nothing received yet')}
            </p>
          ) : (
            entries.map((entry) => (
              <div key={entry.id} className="border rounded-md">
                <div className="flex items-center justify-between px-3 py-1.5 border-b bg-gray-50 text-xs text-gray-600">
                  <span>{new Date(entry.receivedTime).toLocaleTimeString()}</span>
                  <span
                    className={
                      entry.codeCount === null
                        ? 'font-semibold text-red-600'
                        : ''
                    }
                  >
                    {entry.codeCount === null
                      ? t('home.receivedData.invalid', 'Not valid JSON')
                      : `${entry.codeCount} ${t('home.imagePanel.codes', 'codes')}`}
                  </span>
                </div>
                <pre className="px-3 py-2 text-xs font-mono text-gray-700 whitespace-pre-wrap break-all select-text">
                  {entry.data}
                </pre>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    backgroundColor: 'rgba(0,0,0,0.5)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1000,
  },
  modal: {
    backgroundColor: '#fff',
    borderRadius: '12px',
    width: 'min(960px, 92vw)',
    maxHeight: '86vh',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
  },
};
