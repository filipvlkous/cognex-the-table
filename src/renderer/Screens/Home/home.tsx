import { useEffect, useRef, useState } from 'react';
import useTcpStore from '../../useTcpStore';
import './home.css';
import ImagePanel from './components/ImagePanel';
import BottomSideControl from './components/BottomSideControl';
import JobControl from './components/JobControl';
import StatusHeader from './components/StatusHeader';
import ImportPlanPanel from './components/ImportPlanPanel';
import ValidationResultModal from './components/ValidationResultModal';
import { toast, ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import i18n from '../../../i18n';
import InboundSelect from '../InboundSelect/InboundSelect';

// Constants

function Home() {
  const store = useTcpStore();
  const { t } = useTranslation();
  // Restore inboundId from localStorage on mount
  useEffect(() => {
    const stored = localStorage.getItem('inboundId');
    if (stored) {
      const parsed = parseInt(stored, 10);
      console.log('Restoring inboundId from localStorage:', parsed);
    }
  }, []);

  const [loading, setLoading] = useState(false);
  const [isCapturing, setIsCapturing] = useState(false);
  const [showValidation, setShowValidation] = useState(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(
    null,
  );

  const latestMessage = store.messages[store.messages.length - 1];

  // Action Handlers
  const handlePhotoCapture = () => {
    // Second press: stop the repeating trigger — the scan is done, so compare
    // it against the imported file (no plan imported => nothing to compare).
    if (triggerIntervalRef.current) {
      clearInterval(triggerIntervalRef.current);
      triggerIntervalRef.current = null;
      setIsCapturing(false);

      const result = store.runValidation();
      if (result) {
        setShowValidation(true);
        if (!result.ok) {
          toast.error(
            t('home.validation.differs', 'Scan differs from the imported file'),
            { position: 'top-right', autoClose: 5000 },
          );
        }
      }
      return;
    }

    // First press: start sending the trigger every 200ms
    store.clearValidation();
    setIsCapturing(true);
    store.sendMessage('||>trigger on\r\n');
    triggerIntervalRef.current = setInterval(() => {
      store.sendMessage('||>trigger on\r\n');
    }, 500);
  };

  // Clean up the interval if the component unmounts
  useEffect(() => {
    return () => {
      if (triggerIntervalRef.current) {
        clearInterval(triggerIntervalRef.current);
        triggerIntervalRef.current = null;
      }
    };
  }, []);

  const handleSendData = async () => {
    if (!latestMessage || latestMessage.type === 'OK') {
      toast.warning('No data to send', {
        position: 'top-right',
        autoClose: 3000,
      });
      return;
    }

    setLoading(true);
    const toastId = toast.loading('Sending data...', {
      position: 'top-right',
    });

    const data = store.sendDataMessage();

    if (!data) {
      toast.update(toastId, {
        render: 'No data to send',
        type: 'warning',
        isLoading: false,
        autoClose: 3000,
      });
      store.updateContend(false);
      setLoading(false);
      return;
    }

    try {
      const res = await window.APIs.sendDataToApis(data);

      if (res.alensa.success && res.supabase.success) {
        toast.dismiss(toastId);
        if (successTimerRef.current) clearTimeout(successTimerRef.current);

        store.updateContend(true);
      } else {
        toast.dismiss(toastId);
        store.updateContend(false);
      }
    } catch (err) {
      toast.dismiss(toastId);
      store.updateContend(false);
    } finally {
      setLoading(false);
    }
  };

  // Initialize
  useEffect(() => {
    const stored = localStorage.getItem('lang');
    if (stored) {
      console.log('Stored language found:', stored);
      i18n.changeLanguage(JSON.parse(stored));
    }
  }, []);

  // Render Helpers

  return (
    <div style={styles.container} className="bg-gray-100 flex overflow-hidden">
      {/* Sidebar */}
      <aside
        style={{ height: '100vh' }}
        className="w-64 bg-white border-r shadow-sm p-4 flex flex-col"
      >
        {/* Scrolls on short windows so the controls below stay reachable. */}
        <div className="flex-1 min-h-0 overflow-y-auto space-y-4">
          <StatusHeader />
          <ImportPlanPanel onValidated={() => setShowValidation(true)} />
        </div>

        <BottomSideControl />
      </aside>

      <div className="flex-1 flex flex-col min-h-0">
        <ImagePanel
          handlePhotoCapture={handlePhotoCapture}
          handleSendData={handleSendData}
          loading={loading}
          isCapturing={isCapturing}
        />
      </div>
      {showValidation && store.validation && (
        <ValidationResultModal
          result={store.validation}
          onClose={() => setShowValidation(false)}
        />
      )}
      <ToastContainer
        position="top-right"
        autoClose={5000}
        hideProgressBar={true}
        newestOnTop={true}
        closeOnClick={true}
        pauseOnHover={false}
        theme="colored"
        toastClassName="!rounded-2xl !shadow-lg !p-4"
      />
    </div>
  );
}

const styles = {
  container: {
    display: 'flex',
    alignItems: 'stretch',
    height: '100vh',
    width: '100vw',
  },
};

export default Home;
