import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import ConnectionManagerView from '../../components/ConnectionManagerView';
import useTcpStore from '../../useTcpStore';
import {
  DEFAULT_MARKER_PATTERN,
  DEFAULT_PLACE_CODE,
  type GroupingMode,
  type PlaceCodeSettings,
} from '../../utils/codeGroups';
import './settings.css';

// The place code fields as typed, before they're parsed and applied.
type PlaceCodeDraft = Record<keyof PlaceCodeSettings, string>;

const PLACE_CODE_KEYS = Object.keys(
  DEFAULT_PLACE_CODE,
) as (keyof PlaceCodeSettings)[];

const toPlaceCodeDraft = (settings: PlaceCodeSettings): PlaceCodeDraft => ({
  pattern: settings.pattern,
  rowStart: String(settings.rowStart),
  rowLength: String(settings.rowLength),
  firstRowNumber: String(settings.firstRowNumber),
});

// An empty field is not 0 (Number('') is 0), so it's rejected as NaN.
const toNumber = (text: string): number =>
  text.trim() === '' ? NaN : Number(text);

const Settings = () => {
  const { t } = useTranslation();
  const groupingMode = useTcpStore((state) => state.groupingMode);
  const setGroupingMode = useTcpStore((state) => state.setGroupingMode);
  const markerPattern = useTcpStore((state) => state.markerPattern);
  const setMarkerPattern = useTcpStore((state) => state.setMarkerPattern);

  // The field is edited freely and applied on submit: applying on every
  // keystroke would reset the scan while a pattern is still half-typed.
  const [draft, setDraft] = useState(markerPattern);
  const [error, setError] = useState<string | null>(null);

  const applyPattern = (pattern: string): boolean => {
    try {
      setMarkerPattern(pattern);
      setDraft(pattern);
      setError(null);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };

  const palletPattern = useTcpStore((state) => state.palletPattern);
  const setPalletPattern = useTcpStore((state) => state.setPalletPattern);
  const [palletDraft, setPalletDraft] = useState(palletPattern);
  const [palletError, setPalletError] = useState<string | null>(null);

  const applyPalletPattern = (pattern: string): boolean => {
    try {
      setPalletPattern(pattern);
      setPalletDraft(pattern);
      setPalletError(null);
      return true;
    } catch (e) {
      setPalletError((e as Error).message);
      return false;
    }
  };

  const placeCode = useTcpStore((state) => state.placeCode);
  const setPlaceCode = useTcpStore((state) => state.setPlaceCode);
  const [placeDraft, setPlaceDraft] = useState(() =>
    toPlaceCodeDraft(placeCode),
  );
  const [placeError, setPlaceError] = useState<string | null>(null);

  const savedPlaceDraft = toPlaceCodeDraft(placeCode);
  const placeChanged = PLACE_CODE_KEYS.some(
    (key) => placeDraft[key].trim() !== savedPlaceDraft[key],
  );
  const placeIsDefault = PLACE_CODE_KEYS.every(
    (key) => placeCode[key] === DEFAULT_PLACE_CODE[key],
  );

  const applyPlaceCode = (fields: PlaceCodeDraft): boolean => {
    try {
      const settings = {
        pattern: fields.pattern.trim(),
        rowStart: toNumber(fields.rowStart),
        rowLength: toNumber(fields.rowLength),
        firstRowNumber: toNumber(fields.firstRowNumber),
      };
      setPlaceCode(settings);
      setPlaceDraft(toPlaceCodeDraft(settings));
      setPlaceError(null);
      return true;
    } catch (e) {
      setPlaceError((e as Error).message);
      return false;
    }
  };

  const editPlaceDraft = (key: keyof PlaceCodeSettings, value: string) => {
    setPlaceDraft({ ...placeDraft, [key]: value });
    setPlaceError(null);
  };

  // Leaving applies a pattern typed but not applied, so it isn't lost by
  // forgetting Apply. An invalid one keeps the page open with its error.
  const applyPending = (): boolean => {
    const marker = draft.trim();
    const pallet = palletDraft.trim();
    const markerOk =
      groupingMode !== 'position' ||
      marker === '' ||
      marker === markerPattern ||
      applyPattern(marker);
    const placeOk =
      groupingMode !== 'sync' ||
      placeDraft.pattern.trim() === '' ||
      !placeChanged ||
      applyPlaceCode(placeDraft);
    const palletOk = pallet === palletPattern || applyPalletPattern(pallet);
    return markerOk && placeOk && palletOk;
  };

  return (
    <div style={{ padding: 20 }}>
      <Link
        to="/"
        className="btn-link"
        onClick={(e) => {
          if (!applyPending()) e.preventDefault();
        }}
      >
        <span> ← Back</span>
      </Link>
      <div style={{ paddingInline: '20px' }}></div>
      <ConnectionManagerView />
      <div
        style={{ marginTop: 10 }}
        className="bg-white rounded-lg shadow-sm p-6"
      >
        <h2 className="text-xl font-semibold mb-4">
          {t('settings.groupingMode.title', 'Code grouping')}
        </h2>
        <select
          value={groupingMode}
          onChange={(e) => setGroupingMode(e.target.value as GroupingMode)}
          className="w-full px-3 py-2 border border-gray-300 rounded-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          <option value="position">
            {t(
              'settings.groupingMode.position',
              'Position codes (pattern below)',
            )}
          </option>
          <option value="sync">
            {t('settings.groupingMode.sync', 'Rows between SYNC codes')}
          </option>
        </select>
        <p className="mt-2 text-sm text-gray-500">
          {groupingMode === 'sync'
            ? t(
                'settings.groupingMode.syncHint',
                'SYNC-1, SYNC-2, … split the scan into rows by source and x: codes between SYNC-1 and SYNC-2 are row 1, between SYNC-2 and SYNC-3 row 2. Codes before SYNC-1 are row 0; codes past the last SYNC are in its row. Each photo is one column: a code like A1-04-01-C in it names its rows by counting, row 0 is A1-04-00-C, row 1 A1-04-01-C. The scan starts with the photo that reads SYNC-1; codes read before it are ignored.',
              )
            : t(
                'settings.groupingMode.positionHint',
                'A code matching the position pattern below is a position; the codes to its left belong to it.',
              )}
        </p>
        <p className="mt-1 text-xs text-gray-400">
          {t(
            'settings.groupingMode.resetNote',
            'Changing the mode resets the current scan.',
          )}
        </p>

        {groupingMode === 'position' && (
          <form
            className="mt-4 border-t border-gray-200 pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              applyPattern(draft.trim());
            }}
          >
            <h3 className="font-semibold mb-2">
              {t('settings.markerPattern.title', 'Position code pattern')}
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={draft}
                spellCheck={false}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setError(null);
                }}
                placeholder={DEFAULT_MARKER_PATTERN}
                className="flex-1 px-3 py-2 border border-gray-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={draft.trim() === '' || draft.trim() === markerPattern}
                className="px-4 py-2 bg-blue-600 text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('settings.markerPattern.apply', 'Apply')}
              </button>
              <button
                type="button"
                disabled={markerPattern === DEFAULT_MARKER_PATTERN}
                onClick={() => applyPattern(DEFAULT_MARKER_PATTERN)}
                className="px-4 py-2 border border-gray-300 rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('settings.markerPattern.reset', 'Reset to default')}
              </button>
            </div>
            {error ? (
              <p className="mt-2 text-sm text-red-600">
                {t('settings.markerPattern.invalid', 'Invalid regex')}: {error}
              </p>
            ) : (
              <p className="mt-2 text-sm text-gray-500">
                {t(
                  'settings.markerPattern.hint',
                  'JavaScript regex a code must match to count as a position. Anchor it with ^ and $ so it matches the whole code; matching is case-sensitive. Default: ^[0-9]{7}$ (7 digits). Applying it resets the current scan.',
                )}
              </p>
            )}
          </form>
        )}

        {groupingMode === 'sync' && (
          <form
            className="mt-4 border-t border-gray-200 pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              applyPlaceCode(placeDraft);
            }}
          >
            <h3 className="font-semibold mb-2">
              {t('settings.placeCodePattern.title', 'Place code pattern')}
            </h3>
            <div className="flex gap-2">
              <input
                type="text"
                value={placeDraft.pattern}
                spellCheck={false}
                onChange={(e) => editPlaceDraft('pattern', e.target.value)}
                placeholder={DEFAULT_PLACE_CODE.pattern}
                className="flex-1 px-3 py-2 border border-gray-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={placeDraft.pattern.trim() === '' || !placeChanged}
                className="px-4 py-2 bg-blue-600 text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('settings.markerPattern.apply', 'Apply')}
              </button>
              <button
                type="button"
                disabled={placeIsDefault}
                onClick={() =>
                  applyPlaceCode(toPlaceCodeDraft(DEFAULT_PLACE_CODE))
                }
                className="px-4 py-2 border border-gray-300 rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {t('settings.markerPattern.reset', 'Reset to default')}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-4 text-sm">
              {(
                [
                  [
                    'rowStart',
                    t(
                      'settings.placeCodePattern.rowStart',
                      'Row starts at character',
                    ),
                    1,
                  ],
                  [
                    'rowLength',
                    t('settings.placeCodePattern.rowLength', 'Row length'),
                    1,
                  ],
                  [
                    'firstRowNumber',
                    t('settings.placeCodePattern.firstRow', 'Number for row 0'),
                    0,
                  ],
                ] as const
              ).map(([key, label, min]) => (
                <label key={key} className="flex items-center gap-2">
                  {label}
                  <input
                    type="number"
                    min={min}
                    step={1}
                    value={placeDraft[key]}
                    onChange={(e) => editPlaceDraft(key, e.target.value)}
                    className="w-20 px-3 py-2 border border-gray-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </label>
              ))}
            </div>
            {placeError ? (
              <p className="mt-2 text-sm text-red-600">{placeError}</p>
            ) : (
              <p className="mt-2 text-sm text-gray-500">
                {t(
                  'settings.placeCodePattern.hint',
                  "JavaScript regex a code must match to be a place code; matching is case-insensitive. A row's number sits in the place code's characters from Row starts at character (counted from 1), Row length long; Number for row 0 is the number row 0 carries. Each row is named by the place code read in its photo that carries the row's number, as read. When the photo didn't read it, the row's number is written into another place code from the photo, every other character kept as read. Default: ^[A-Z]\\d+-\\d{2}-\\d{2}-[A-Z]$, 7, 2, 0: row 2 of a photo with A1-04-01-C is A1-04-02-C. With ^FL\\d{3}([AC])\\d{5}$, 7, 1, 0: row 0 of a photo with FL069C10439 is FL069C00439. Applying it resets the current scan.",
                )}
              </p>
            )}
          </form>
        )}

        <form
          className="mt-4 border-t border-gray-200 pt-4"
          onSubmit={(e) => {
            e.preventDefault();
            applyPalletPattern(palletDraft.trim());
          }}
        >
          <h3 className="font-semibold mb-2">
            {t('settings.palletPattern.title', 'Pallet code pattern')}
          </h3>
          <div className="flex gap-2">
            <input
              type="text"
              value={palletDraft}
              spellCheck={false}
              onChange={(e) => {
                setPalletDraft(e.target.value);
                setPalletError(null);
              }}
              placeholder={t(
                'settings.palletPattern.placeholder',
                'Empty: keep every code',
              )}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-md font-mono focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="submit"
              disabled={palletDraft.trim() === palletPattern}
              className="px-4 py-2 bg-blue-600 text-white rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t('settings.markerPattern.apply', 'Apply')}
            </button>
            <button
              type="button"
              disabled={palletPattern === ''}
              onClick={() => applyPalletPattern('')}
              className="px-4 py-2 border border-gray-300 rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t('settings.palletPattern.clear', 'Clear')}
            </button>
          </div>
          {palletError ? (
            <p className="mt-2 text-sm text-red-600">
              {t('settings.markerPattern.invalid', 'Invalid regex')}:{' '}
              {palletError}
            </p>
          ) : (
            <p className="mt-2 text-sm text-gray-500">
              {t(
                'settings.palletPattern.hint',
                "JavaScript regex a pallet code must match to be saved; codes that don't match are dropped as they arrive. Position, SYNC and place codes are always kept. Empty keeps every code. Example: ^B[0-9]{9}$ keeps B000016420 and drops 12asd12das. Applying it resets the current scan.",
              )}
            </p>
          )}
        </form>
      </div>
    </div>
  );
};

export default Settings;
