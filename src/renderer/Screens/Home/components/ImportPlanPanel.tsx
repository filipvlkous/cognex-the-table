import { useRef, useState } from 'react';
import { FileCheck2, FileUp, ListChecks, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'react-toastify';
import useTcpStore from '../../../useTcpStore';

type ImportPlanPanelProps = {
  // Opens the result view; the panel itself only triggers the validation.
  onValidated: () => void;
};

export default function ImportPlanPanel({ onValidated }: ImportPlanPanelProps) {
  const { t } = useTranslation();
  const store = useTcpStore();
  const inputRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);

  const plan = store.importPlan;
  const hasScan =
    (store.messages[store.messages.length - 1]?.content.length ?? 0) > 0;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    try {
      const plan = store.importPlanFromFile(await file.text(), file.name);
      toast.success(
        t('home.importPlan.imported', {
          positions: plan.positions.length,
          pallets: plan.totalPallets,
          defaultValue:
            'Imported {{positions}} positions / {{pallets}} pallets',
        }),
        { position: 'top-right', autoClose: 3000 },
      );
      // Malformed or duplicate rows are skipped rather than failing the import,
      // so surface them instead of silently importing a shorter plan.
      if (plan.warnings.length > 0) {
        toast.warning(
          t('home.importPlan.warnings', {
            count: plan.warnings.length,
            defaultValue: '{{count}} rows skipped: {{first}}',
            first: plan.warnings[0],
          }),
          { position: 'top-right', autoClose: 8000 },
        );
      }
    } catch (err: any) {
      toast.error(
        `${t('home.importPlan.importFailed', 'Import failed')}: ${err?.message ?? err}`,
        { position: 'top-right', autoClose: 6000 },
      );
    } finally {
      setReading(false);
      // Reset so re-picking the same file fires onChange again.
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleValidate = () => {
    const result = store.runValidation();
    if (!result) {
      toast.warning(
        t('home.importPlan.nothingToValidate', 'Nothing to validate yet'),
        {
          position: 'top-right',
          autoClose: 3000,
        },
      );
      return;
    }
    onValidated();
  };

  return (
    <div className="border-t border-gray-200 pt-3">
      <input
        ref={inputRef}
        type="file"
        accept=".csv,.txt,.tsv,text/csv,text/plain"
        className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])}
      />

      {plan ? (
        <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
          <div className="flex items-start justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-medium text-gray-700 min-w-0">
              <FileCheck2 size={16} className="shrink-0 text-green-600" />
              <span className="truncate" title={plan.fileName}>
                {plan.fileName}
              </span>
            </span>
            <button
              onClick={store.clearImportPlan}
              title={t('home.importPlan.clear', 'Remove imported file')}
              className="shrink-0 text-gray-400 hover:text-red-500 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-500">
            {plan.positions.length}{' '}
            {t('home.importPlan.positions', 'positions')} · {plan.totalPallets}{' '}
            {t('home.importPlan.pallets', 'pallets')}
          </p>
          <button
            onClick={() => inputRef.current?.click()}
            disabled={reading}
            className="mt-2 w-full text-xs text-blue-600 hover:underline cursor-pointer disabled:opacity-50"
          >
            {t('home.importPlan.replace', 'Import another file')}
          </button>
        </div>
      ) : (
        <button
          onClick={() => inputRef.current?.click()}
          disabled={reading}
          className="w-full px-4 py-2 cursor-pointer bg-blue-500 text-white rounded-md hover:bg-blue-600 flex items-center justify-center gap-2 hover:scale-105 transition-all duration-200 disabled:opacity-50"
        >
          <FileUp className="w-4 h-4" />
          {t('home.importPlan.import', 'Import file')}
        </button>
      )}

      {plan && (
        <>
          <button
            onClick={handleValidate}
            disabled={!hasScan}
            className="mt-2 w-full px-4 py-2 cursor-pointer bg-gray-800 text-white rounded-md hover:bg-gray-900 flex items-center justify-center gap-2 transition-all duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ListChecks className="w-4 h-4" />
            {t('home.importPlan.validate', 'Validate scan')}
          </button>
          {store.validation && (
            <button
              onClick={onValidated}
              className="mt-2 w-full text-xs cursor-pointer"
              style={{ color: store.validation.ok ? '#16a34a' : '#dc2626' }}
            >
              {store.validation.ok
                ? t('home.importPlan.lastOk', 'Last check: matches')
                : t(
                    'home.importPlan.lastNok',
                    'Last check: {{count}} differences',
                    {
                      count:
                        store.validation.counts.missing +
                        store.validation.counts.extra +
                        store.validation.unassigned.length,
                    },
                  )}
            </button>
          )}
        </>
      )}

      <p className="mt-2 text-[10px] leading-tight text-gray-400">
        {t(
          'home.importPlan.formatHint',
          'Format: one row per pallet — position;pallet',
        )}
      </p>
    </div>
  );
}
