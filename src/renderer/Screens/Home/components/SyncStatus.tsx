import { useMemo } from 'react';
import { AlertTriangle, ScanLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import useTcpStore from '../../../useTcpStore';
import { syncNumbers } from '../../../utils/codeGroups';

// Which SYNC codes the scan has. A sync scan starts once SYNC-1 is read (see
// mergeSyncCodes), so SYNC-1 decides whether it is ready. Shown in sync mode
// only.
export default function SyncStatus() {
  const { t } = useTranslation();
  const groupingMode = useTcpStore((state) => state.groupingMode);
  const latestMessage = useTcpStore(
    (state) => state.messages[state.messages.length - 1],
  );

  // SYNC-1 up to the highest SYNC read, each marked loaded or missing. How many
  // SYNC codes the table has isn't known, so none past the highest can be shown.
  const syncs = useMemo(() => {
    const loaded = syncNumbers(latestMessage?.content ?? []);
    const highest = Math.max(1, ...loaded);
    return Array.from({ length: highest }, (_, i) => ({
      n: i + 1,
      loaded: loaded.includes(i + 1),
    }));
  }, [latestMessage?.id]);

  if (groupingMode !== 'sync') return null;

  const ready = syncs[0].loaded;

  return (
    <div
      className={`rounded-lg border p-3 ${
        ready ? 'border-green-200 bg-green-50' : 'border-red-200 bg-red-50'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium text-gray-700">
          <ScanLine
            size={16}
            className={`shrink-0 ${ready ? 'text-green-600' : 'text-red-500'}`}
          />
          {t('home.statusHeader.syncCodes', 'SYNC codes')}
        </span>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            ready ? 'bg-green-600 text-white' : 'bg-red-500 text-white'
          }`}
        >
          {ready
            ? t('home.statusHeader.syncReady', 'Ready')
            : t('home.statusHeader.syncNotReady', 'Not ready')}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {syncs.map(({ n, loaded }) => (
          <span
            key={n}
            title={
              loaded
                ? t('home.statusHeader.syncLoaded', 'Loaded')
                : t('home.statusHeader.syncMissing', 'Missing')
            }
            className={`flex flex-col items-center rounded-md border py-1 leading-none ${
              loaded
                ? 'border-green-600 bg-green-600 text-white'
                : 'border-dashed border-red-300 bg-white text-red-500'
            }`}
          >
            <span className="text-[9px] font-semibold tracking-wider opacity-80">
              SYNC
            </span>
            <span className="mt-0.5 text-base font-bold">{n}</span>
          </span>
        ))}
      </div>

      {!ready && (
        <p className="mt-3 flex items-start gap-1.5 text-xs text-red-700">
          <AlertTriangle size={14} className="mt-px shrink-0" />
          {t('home.statusHeader.syncNeeded', 'Scan SYNC-1 first')}
        </p>
      )}
    </div>
  );
}
