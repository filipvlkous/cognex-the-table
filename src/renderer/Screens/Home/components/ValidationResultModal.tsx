import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  MapPin,
  MinusCircle,
  PlusCircle,
  Search,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  PositionResult,
  ValidationResult,
} from '../../../utils/importPlan';

const PAGE_SIZES = [100, 200, 500];

type Props = {
  result: ValidationResult;
  onClose: () => void;
};

const STATUS_STYLE: Record<
  PositionResult['status'],
  { color: string; bg: string }
> = {
  ok: { color: '#16a34a', bg: 'rgba(34,197,94,0.12)' },
  mismatch: { color: '#dc2626', bg: 'rgba(220,38,38,0.12)' },
  notScanned: { color: '#d97706', bg: 'rgba(217,119,6,0.12)' },
  unexpected: { color: '#dc2626', bg: 'rgba(220,38,38,0.12)' },
};

export default function ValidationResultModal({ result, onClose }: Props) {
  const { t } = useTranslation();
  const { counts } = result;

  const statusLabel = (status: PositionResult['status']) =>
    ({
      ok: t('home.validation.status.ok', 'OK'),
      mismatch: t('home.validation.status.mismatch', 'Mismatch'),
      notScanned: t('home.validation.status.notScanned', 'Not scanned'),
      unexpected: t('home.validation.status.unexpected', 'Not in file'),
    })[status];

  const [query, setQuery] = useState('');
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [page, setPage] = useState(0);

  // Problems first — an operator fixing the pallet needs those, not the OK rows.
  const positions = useMemo(
    () =>
      [...result.positions].sort((a, b) =>
        a.status === b.status
          ? 0
          : a.status === 'ok'
            ? 1
            : b.status === 'ok'
              ? -1
              : 0,
      ),
    [result.positions],
  );

  // Matches the position code or any pallet named in the row, so an operator
  // can paste a pallet code and find the bay it ended up in.
  const filtered = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return positions;
    return positions.filter(
      (p) =>
        p.position.toUpperCase().includes(q) ||
        p.expected.some((c) => c.toUpperCase().includes(q)) ||
        p.scanned.some((c) => c.toUpperCase().includes(q)),
    );
  }, [positions, query]);

  const filteredUnassigned = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return result.unassigned;
    return result.unassigned.filter((c) => c.toUpperCase().includes(q));
  }, [result.unassigned, query]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  // A shrinking result set can leave the view past the last page.
  useEffect(() => {
    setPage((prev) => Math.min(prev, pageCount - 1));
  }, [pageCount]);

  const start = page * pageSize;
  const pageItems = filtered.slice(start, start + pageSize);

  return (
    <div style={styles.overlay} onClick={onClose}>
      <div style={styles.modal} onClick={(e) => e.stopPropagation()}>
        {/* Verdict */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b shrink-0"
          style={{
            backgroundColor: result.ok
              ? 'rgba(34,197,94,0.12)'
              : 'rgba(220,38,38,0.12)',
          }}
        >
          <span
            className="flex items-center gap-2 text-lg font-semibold"
            style={{ color: result.ok ? '#16a34a' : '#dc2626' }}
          >
            {result.ok ? (
              <CheckCircle2 size={22} />
            ) : (
              <AlertTriangle size={22} />
            )}
            {result.ok
              ? t('home.validation.matches', 'Scan matches the imported file')
              : t(
                  'home.validation.differs',
                  'Scan differs from the imported file',
                )}
          </span>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-800 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Totals */}
        <div className="grid grid-cols-5 gap-2 px-5 py-3 border-b text-center shrink-0">
          <Stat
            label={t('home.validation.expected', 'Expected')}
            value={counts.expectedPallets}
          />
          <Stat
            label={t('home.validation.scanned', 'Scanned')}
            value={counts.scannedPallets}
          />
          <Stat
            label={t('home.validation.matched', 'Matched')}
            value={counts.matched}
            color="#16a34a"
          />
          <Stat
            label={t('home.validation.missing', 'Missing')}
            value={counts.missing}
            color="#dc2626"
          />
          <Stat
            label={t('home.validation.extra', 'Extra')}
            value={counts.extra}
            color="#dc2626"
          />
        </div>

        {/* Search + page size */}
        <div className="flex items-center gap-2 px-5 py-2 border-b shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search
              size={14}
              className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"
            />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder={t(
                'home.validation.searchPlaceholder',
                'Search position or pallet code',
              )}
              className="w-full pl-7 pr-7 py-1.5 text-sm border border-gray-200 rounded-md focus:outline-none focus:border-gray-400"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setPage(0);
                }}
                title={t('home.validation.clearSearch', 'Clear search')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 cursor-pointer"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(0);
            }}
            className="py-1.5 px-2 text-sm border border-gray-200 rounded-md cursor-pointer focus:outline-none focus:border-gray-400"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {t('home.validation.perPage', '{{count}} / page', {
                  count: size,
                })}
              </option>
            ))}
          </select>
        </div>

        {/* Per position */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3">
          <p className="text-xs text-gray-500 mb-2">
            {result.fileName} · {counts.positionsOk}/{counts.positionsTotal}{' '}
            {t('home.validation.positionsOk', 'positions OK')}
            {query &&
              ` · ${t(
                'home.validation.matchingPositions',
                '{{count}} matching',
                {
                  count: filtered.length,
                },
              )}`}
          </p>

          {filtered.length === 0 && filteredUnassigned.length === 0 && (
            <p className="py-6 text-center text-sm text-gray-500">
              {t('home.validation.noMatches', 'Nothing matches this search')}
            </p>
          )}

          {pageItems.map((p) => {
            const style = STATUS_STYLE[p.status];
            return (
              <div
                key={`${p.status}-${p.position}`}
                className="mb-2 rounded-lg border border-gray-200"
              >
                <div
                  className="flex items-center justify-between px-3 py-2 rounded-t-lg"
                  style={{ backgroundColor: style.bg }}
                >
                  <span
                    className="flex items-center gap-2 text-sm font-semibold"
                    style={{ color: style.color }}
                  >
                    <MapPin size={14} />
                    {p.position}
                  </span>
                  <span
                    className="text-xs font-semibold"
                    style={{ color: style.color }}
                  >
                    {statusLabel(p.status)} · {p.matched.length}/
                    {p.expected.length}
                  </span>
                </div>

                {(p.missing.length > 0 || p.extra.length > 0) && (
                  <div className="px-3 py-2 space-y-1">
                    {p.missing.map((m) => (
                      <div
                        key={`m-${m.pallet}`}
                        className="flex items-center gap-2 text-xs text-red-600"
                      >
                        <MinusCircle size={12} className="shrink-0" />
                        <span className="font-mono">{m.pallet}</span>
                        <span className="text-gray-500">
                          {m.foundAt
                            ? t(
                                'home.validation.foundAt',
                                'scanned at {{position}}',
                                {
                                  position: m.foundAt,
                                },
                              )
                            : t(
                                'home.validation.notScannedAtAll',
                                'not scanned',
                              )}
                        </span>
                      </div>
                    ))}
                    {p.extra.map((e) => (
                      <div
                        key={`e-${e.pallet}`}
                        className="flex items-center gap-2 text-xs text-orange-600"
                      >
                        <PlusCircle size={12} className="shrink-0" />
                        <span className="font-mono">{e.pallet}</span>
                        <span className="text-gray-500">
                          {e.foundAt
                            ? t(
                                'home.validation.expectedAt',
                                'expected at {{position}}',
                                {
                                  position: e.foundAt,
                                },
                              )
                            : t('home.validation.notInFile', 'not in file')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}

          {filteredUnassigned.length > 0 && (
            <div className="mb-2 rounded-lg border border-gray-200">
              <div className="px-3 py-2 rounded-t-lg bg-gray-100 text-sm font-semibold text-gray-600">
                {t('home.validation.unassigned', 'Scanned without a position')}{' '}
                · {filteredUnassigned.length}
              </div>
              <div className="px-3 py-2 space-y-1">
                {filteredUnassigned.slice(0, pageSize).map((code) => (
                  <div key={code} className="text-xs font-mono text-gray-700">
                    {code}
                  </div>
                ))}
                {filteredUnassigned.length > pageSize && (
                  <p className="text-xs text-gray-500 pt-1">
                    {t('home.validation.andMore', '+{{count}} more', {
                      count: filteredUnassigned.length - pageSize,
                    })}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t shrink-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage((prev) => Math.max(0, prev - 1))}
              disabled={page === 0}
              className="p-1.5 rounded-md border border-gray-200 cursor-pointer hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-xs text-gray-600 tabular-nums">
              {t('home.validation.pageOf', 'Page {{page}} of {{pages}}', {
                page: page + 1,
                pages: pageCount,
              })}
            </span>
            <button
              type="button"
              onClick={() =>
                setPage((prev) => Math.min(pageCount - 1, prev + 1))
              }
              disabled={page >= pageCount - 1}
              className="p-1.5 rounded-md border border-gray-200 cursor-pointer hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <ChevronRight size={16} />
            </button>
            <span className="text-xs text-gray-400 tabular-nums">
              {filtered.length > 0
                ? t(
                    'home.validation.showingRange',
                    'showing {{from}}-{{to}} of {{total}}',
                    {
                      from: start + 1,
                      to: Math.min(start + pageSize, filtered.length),
                      total: filtered.length,
                    },
                  )
                : ''}
            </span>
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 rounded-md bg-gray-800 text-white text-sm cursor-pointer hover:bg-gray-900"
          >
            {t('home.validation.close', 'Close')}
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color?: string;
}) {
  return (
    <div>
      <p
        className="text-lg font-semibold"
        style={{ color: color ?? '#111827' }}
      >
        {value}
      </p>
      <p className="text-[11px] text-gray-500">{label}</p>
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
    width: 'min(760px, 92vw)',
    maxHeight: '86vh',
    display: 'flex',
    flexDirection: 'column',
    overflow: 'hidden',
    boxShadow: '0 8px 32px rgba(0,0,0,0.25)',
  },
};
