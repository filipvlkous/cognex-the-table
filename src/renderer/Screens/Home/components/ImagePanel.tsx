import { useMemo, useState } from 'react';
import {
  Camera,
  Download,
  Loader2,
  MapPin,
  PackageSearch,
  Search,
  X,
} from 'lucide-react';
import useTcpStore from '../../../useTcpStore';
import { useTranslation } from 'react-i18next';
import { groupCodes, hasSync1, isPlaceCode } from '../../../utils/codeGroups';
import { scanToCsv } from '../../../utils/importPlan';

// A scan can hold thousands of positions; only the latest ones are listed.
// Search looks through the whole scan.
const MAX_POSITIONS = 30;

type ImagePanelProps = {
  handlePhotoCapture: () => void;
  handleSendData: () => void;
  loading: boolean;
  isCapturing: boolean;
};

export default function ImagePanel({
  handlePhotoCapture,
  handleSendData,
  loading,
  isCapturing,
}: ImagePanelProps) {
  const store = useTcpStore();
  const { t } = useTranslation();
  const isConnected = store.connections.some((c) => c.status === 'connected');
  const [query, setQuery] = useState('');

  const latestMessage = store.messages[store.messages.length - 1];

  // Recompute grouping only when the message actually changes, not on every
  // render (e.g. typing in search). addMessage produces a fresh content array
  // per message, so keying on id is enough.
  const { scan, codeCount, waitingForSync } = useMemo(() => {
    const codes = latestMessage?.content ?? [];
    return {
      scan: groupCodes(codes, store.groupingMode),
      codeCount: codes.length,
      waitingForSync: store.groupingMode === 'sync' && !hasSync1(codes),
    };
  }, [latestMessage?.id, store.groupingMode]);

  const { positions, unassigned } = useMemo(() => {
    const q = query.trim().toUpperCase();
    const matches = (text: string) => text.toUpperCase().includes(q);
    const found = q
      ? scan.positions.filter(
          (p) => matches(p.position) || p.codes.some(matches),
        )
      : scan.positions;
    return {
      positions: found.slice(-MAX_POSITIONS),
      unassigned: q ? scan.unassigned.filter(matches) : scan.unassigned,
    };
  }, [scan, query]);

  const hasScanData = scan.positions.length > 0 || scan.unassigned.length > 0;

  let emptyText = t('home.imagePanel.noScanData', 'Waiting for scan data…');
  if (hasScanData) {
    emptyText = t('home.validation.noMatches', 'Nothing matches this search');
  } else if (waitingForSync) {
    // A sync scan ignores codes until SYNC-1 is read (see mergeSyncCodes).
    emptyText = t('home.imagePanel.waitingForSync', 'Waiting for SYNC-1…');
  }

  // Exports the whole scan, not just the listed positions. Electron asks where
  // to save the download.
  const handleExport = () => {
    const url = URL.createObjectURL(
      new Blob([scanToCsv(scan)], { type: 'text/csv' }),
    );
    const link = document.createElement('a');
    link.href = url;
    // Local time, e.g. scan-2026-09-17-14-05-09.csv ('sv-SE' formats as ISO).
    link.download = `scan-${new Date().toLocaleString('sv-SE').replace(/[ :]/g, '-')}.csv`;
    link.click();
    // Revoked later so the save dialog doesn't lose the file.
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const isNok = latestMessage?.type === 'NOK';
  const accent = isNok ? '#dc2626' : '#16a34a';
  const accentFill = isNok ? 'rgba(220,38,38,0.12)' : 'rgba(34,197,94,0.12)';

  // Codes without a group go into a trailing "ungrouped" section so nothing is
  // silently dropped.
  const renderGroup = (label: string, codes: string[], marker: boolean) => (
    <div key={marker ? `g-${label}` : 'ungrouped'}>
      <div
        className="h-10 flex items-center justify-between px-3 border-b"
        style={{ backgroundColor: marker ? accentFill : '#f3f4f6' }}
      >
        <span
          className="flex items-center gap-2 text-sm font-semibold truncate"
          style={{ color: marker ? accent : '#6b7280' }}
        >
          <MapPin size={14} className="shrink-0" />
          <span className="truncate">{label}</span>
        </span>
        <span className="text-xs text-gray-500 shrink-0 ml-2">
          {codes.length} {t('home.imagePanel.items', 'items')}
        </span>
      </div>
      {codes.map((text) => (
        <div
          key={text}
          className="h-7 flex items-center px-3 text-xs text-gray-700 border-b border-gray-50"
        >
          <span className="truncate font-mono">{text}</span>
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex flex-1 gap-4 pt-0 min-h-0">
      <div className="bg-white rounded-xl shadow-lg flex flex-col h-full min-h-0 w-full">
        {/* Header */}
        {latestMessage && (
          <div className="w-full px-4 py-2 border-b shrink-0 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search
                  size={14}
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"
                />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t(
                    'home.validation.searchPlaceholder',
                    'Search position or pallet code',
                  )}
                  className="w-full pl-7 pr-7 py-1.5 text-sm border border-gray-200 rounded-md focus:outline-none focus:border-gray-400"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    title={t('home.validation.clearSearch', 'Clear search')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={handleExport}
                disabled={!hasScanData}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-sm text-gray-700 border border-gray-200 rounded-md hover:bg-gray-50 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <Download size={14} />
                {t('home.imagePanel.exportCsv', 'Export CSV')}
              </button>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-medium text-gray-700">
                <PackageSearch size={16} />
                {scan.positions.length} {t('home.imagePanel.groups', 'groups')}{' '}
                · {codeCount} {t('home.imagePanel.codes', 'codes')}
              </span>
              <span
                className="text-xs font-semibold px-2 py-0.5 rounded-full"
                style={{ color: accent, backgroundColor: accentFill }}
              >
                {latestMessage.type}
              </span>
            </div>
          </div>
        )}

        {/* Latest groups of data */}
        <div className="flex-1 min-h-0 w-full overflow-y-auto">
          {positions.length > 0 || unassigned.length > 0 ? (
            <>
              {positions.map((group) =>
                renderGroup(
                  store.groupingMode === 'sync' && !isPlaceCode(group.position)
                    ? t('home.imagePanel.row', 'Row {{row}}', {
                        row: group.position,
                      })
                    : group.position,
                  group.codes,
                  true,
                ),
              )}
              {unassigned.length > 0 &&
                renderGroup(
                  t('home.imagePanel.ungrouped', 'Ungrouped'),
                  unassigned,
                  false,
                )}
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center text-gray-400 gap-2">
              <PackageSearch size={48} strokeWidth={1.5} />
              <span className="text-sm">{emptyText}</span>
            </div>
          )}
        </div>

        <div
          className="button-container shrink-0"
          style={{ marginBottom: '1rem' }}
        >
          {isConnected !== null ? (
            <button
              disabled={(store.cameraBtnDisabled || loading) && !isCapturing}
              onClick={handlePhotoCapture}
              className="photo-button"
            >
              {isCapturing || store.cameraBtnDisabled || loading ? (
                <Loader2 size={20} className="animate-spin" />
              ) : (
                <Camera size={20} />
              )}
              {isCapturing
                ? t('home.imagePanel.stop')
                : store.cameraBtnDisabled || loading
                  ? t('home.imagePanel.loading')
                  : t('home.imagePanel.takePhoto')}
            </button>
          ) : (
            <button className="disabled-button" disabled>
              {t('home.imagePanel.connectCamera')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
