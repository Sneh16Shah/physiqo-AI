import React, { useState } from 'react';
import { bodyCompApi } from '../../../api/bodycomp.api';
import { toast } from '../../../stores/toastStore';

interface ManualReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

interface MetricFieldDef {
  key: string;
  label: string;
  unit: string;
  placeholder: string;
  helper: string;
  essential?: boolean;
}

const ESSENTIAL_METRICS: MetricFieldDef[] = [
  {
    key: 'weight',
    label: 'Body Weight',
    unit: 'kg',
    placeholder: 'e.g. 74.5',
    helper: 'Anchor metric used to compute mass ratios & track overall change',
    essential: true,
  },
  {
    key: 'body_fat_pct',
    label: 'Body Fat Percentage',
    unit: '%',
    placeholder: 'e.g. 18.5',
    helper: 'Primary fat-loss & recomposition indicator',
    essential: true,
  },
  {
    key: 'skeletal_muscle_mass',
    label: 'Skeletal Muscle Mass',
    unit: 'kg',
    placeholder: 'e.g. 34.2',
    helper: 'Tracks lean muscle growth vs retention during a cut',
    essential: true,
  },
  {
    key: 'water_percentage',
    label: 'Body Water Percentage',
    unit: '%',
    placeholder: 'e.g. 58.0',
    helper: 'Hydration & glycogen context (explains daily weight swings)',
    essential: true,
  },
];

const SECONDARY_METRICS: MetricFieldDef[] = [
  {
    key: 'body_fat_mass',
    label: 'Body Fat Mass',
    unit: 'kg',
    placeholder: 'Auto or manual',
    helper: 'Weight x Body Fat %',
  },
  {
    key: 'fat_free_mass',
    label: 'Fat-Free / Lean Mass',
    unit: 'kg',
    placeholder: 'Auto or manual',
    helper: 'Weight - Body Fat Mass',
  },
  {
    key: 'water_content',
    label: 'Total Body Water',
    unit: 'kg',
    placeholder: 'Auto or manual',
    helper: 'Fluid mass in kg',
  },
  {
    key: 'visceral_fat_level',
    label: 'Visceral Fat Level',
    unit: 'level',
    placeholder: 'e.g. 7',
    helper: 'Internal abdominal fat risk (1-12 healthy)',
  },
  {
    key: 'bmr',
    label: 'Basal Metabolic Rate (BMR)',
    unit: 'kcal',
    placeholder: 'Auto or manual',
    helper: 'Resting daily calorie burn',
  },
  {
    key: 'bmi',
    label: 'BMI',
    unit: 'kg/m²',
    placeholder: 'e.g. 23.4',
    helper: 'Weight-to-height ratio',
  },
  {
    key: 'protein',
    label: 'Protein Mass',
    unit: 'kg',
    placeholder: 'e.g. 11.8',
    helper: 'InBody body protein mass',
  },
  {
    key: 'inorganic_salt',
    label: 'Bone / Mineral Mass',
    unit: 'kg',
    placeholder: 'e.g. 4.1',
    helper: 'Skeletal mineral content',
  },
  {
    key: 'waist_hip_ratio',
    label: 'Waist-Hip Ratio',
    unit: 'ratio',
    placeholder: 'e.g. 0.85',
    helper: 'Abdominal fat distribution',
  },
  {
    key: 'health_score',
    label: 'Health / Body Score',
    unit: 'score',
    placeholder: 'e.g. 82',
    helper: 'Overall InBody score',
  },
];

interface CustomMetricRow {
  metricName: string;
  metricValue: string;
  metricUnit: string;
}

export const ManualReportModal: React.FC<ManualReportModalProps> = ({
  isOpen,
  onClose,
  onSaved,
}) => {
  const [reportDate, setReportDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [reportType, setReportType] = useState<string>('MANUAL');
  const [notes, setNotes] = useState<string>('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [customMetrics, setCustomMetrics] = useState<CustomMetricRow[]>([]);
  const [showAdditional, setShowAdditional] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<boolean>(false);

  if (!isOpen) return null;

  const setFieldValue = (key: string, val: string) => {
    setValues((prev) => ({ ...prev, [key]: val }));
  };

  const getNum = (key: string): number | null => {
    const raw = values[key]?.trim();
    if (!raw) return null;
    const n = Number(raw);
    return Number.isNaN(n) ? null : n;
  };

  const handleAutoFillDerived = () => {
    const weight = getNum('weight');
    let fatPct = getNum('body_fat_pct');
    let fatMass = getNum('body_fat_mass');
    let ffm = getNum('fat_free_mass');
    let waterPct = getNum('water_percentage');
    let waterKg = getNum('water_content');
    let bmr = getNum('bmr');

    if (weight == null || weight <= 0) {
      setError('Enter Body Weight first to auto-calculate derived metrics.');
      return;
    }

    setError(null);
    const next: Record<string, string> = { ...values };
    let filledCount = 0;

    if (fatMass == null && fatPct != null) {
      fatMass = Number((weight * (fatPct / 100)).toFixed(2));
      next.body_fat_mass = String(fatMass);
      filledCount++;
    } else if (fatPct == null && fatMass != null) {
      fatPct = Number(((fatMass / weight) * 100).toFixed(1));
      next.body_fat_pct = String(fatPct);
      filledCount++;
    }

    if (ffm == null && fatMass != null) {
      ffm = Number((weight - fatMass).toFixed(2));
      next.fat_free_mass = String(ffm);
      filledCount++;
    }

    if (waterKg == null && waterPct != null) {
      waterKg = Number((weight * (waterPct / 100)).toFixed(1));
      next.water_content = String(waterKg);
      filledCount++;
    } else if (waterKg == null && ffm != null) {
      waterKg = Number((ffm * 0.732).toFixed(1));
      next.water_content = String(waterKg);
      filledCount++;
    }

    if (waterPct == null && waterKg != null) {
      waterPct = Number(((waterKg / weight) * 100).toFixed(1));
      next.water_percentage = String(waterPct);
      filledCount++;
    }

    if (bmr == null && ffm != null && ffm > 0) {
      bmr = Math.round(370 + 21.6 * ffm);
      next.bmr = String(bmr);
      filledCount++;
    }

    setValues(next);
    if (filledCount > 0) {
      setShowAdditional(true);
      toast.info(`Auto-filled ${filledCount} derived metric${filledCount > 1 ? 's' : ''}.`, 'Calculated');
    } else {
      toast.info('Add Body Fat % or Body Fat Mass alongside Weight to derive additional metrics.');
    }
  };

  const handleAddCustomRow = () => {
    setCustomMetrics((prev) => [
      ...prev,
      { metricName: '', metricValue: '', metricUnit: 'kg' },
    ]);
  };

  const handleCustomChange = (
    index: number,
    field: keyof CustomMetricRow,
    val: string
  ) => {
    setCustomMetrics((prev) =>
      prev.map((row, i) => (i === index ? { ...row, [field]: val } : row))
    );
  };

  const handleRemoveCustomRow = (index: number) => {
    setCustomMetrics((prev) => prev.filter((_, i) => i !== index));
  };

  const resetAndClose = () => {
    if (saving) return;
    setError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const allDefs = [...ESSENTIAL_METRICS, ...SECONDARY_METRICS];
    const measurements: Array<{
      metricName: string;
      metricValue: number;
      metricUnit: string;
    }> = [];

    for (const def of allDefs) {
      const raw = values[def.key]?.trim();
      if (raw !== undefined && raw !== '') {
        const num = Number(raw);
        if (Number.isNaN(num) || num < 0) {
          setError(`${def.label} must be a valid non-negative number.`);
          return;
        }
        measurements.push({
          metricName: def.key,
          metricValue: num,
          metricUnit: def.unit,
        });
      }
    }

    for (const row of customMetrics) {
      const cleanName = row.metricName
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '_')
        .replace(/[^a-z0-9_]/g, '');
      const rawVal = row.metricValue.trim();
      if (!cleanName && !rawVal) continue;
      if (!cleanName || !rawVal) {
        setError('Each custom metric needs both a name and a value.');
        return;
      }
      const num = Number(rawVal);
      if (Number.isNaN(num)) {
        setError(`Custom metric "${row.metricName}" must have a numeric value.`);
        return;
      }
      measurements.push({
        metricName: cleanName,
        metricValue: num,
        metricUnit: row.metricUnit || 'kg',
      });
    }

    if (measurements.length === 0) {
      setError('Please enter at least one measurement (such as Body Weight or Body Fat %).');
      return;
    }

    setSaving(true);
    try {
      await bodyCompApi.createReport({
        reportDate,
        reportType,
        notes: notes.trim() || undefined,
        measurements,
      });

      toast.success('Manual body composition report saved!', 'Report Saved');
      setValues({});
      setNotes('');
      setCustomMetrics([]);
      onSaved();
      onClose();
    } catch (err: any) {
      console.error('Failed to create manual body comp report:', err);
      const msg = err?.response?.data?.message || 'Failed to save report. Please try again.';
      setError(msg);
      toast.error(msg, 'Save Error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={resetAndClose}
    >
      <div
        className="bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-start border-b border-surface-200 dark:border-surface-800 pb-4">
          <div>
            <h3 className="text-xl font-bold text-surface-900 dark:text-surface-100">
              Log Body Composition Manually
            </h3>
            <p className="text-xs text-surface-500 dark:text-surface-400 mt-0.5">
              Enter readings from your smart scale, InBody, or DEXA report. Core metrics are marked ★.
            </p>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            disabled={saving}
            className="text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 p-1 rounded-lg hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 p-3 rounded-xl text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Date & Source Type */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                Report Date
              </label>
              <input
                type="date"
                required
                value={reportDate}
                onChange={(e) => setReportDate(e.target.value)}
                className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                Device / Report Type
              </label>
              <select
                value={reportType}
                onChange={(e) => setReportType(e.target.value)}
                className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
              >
                <option value="MANUAL">Manual / Smart Scale</option>
                <option value="INBODY">InBody</option>
                <option value="DEXA">DEXA</option>
                <option value="TANITA">Tanita</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
          </div>

          {/* Essential Metrics */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400">
                  ★ Essential Metrics (Most Needed)
                </h4>
                <p className="text-[11px] text-surface-500 dark:text-surface-400">
                  Fill what your scale provides — Weight, Body Fat %, Skeletal Muscle Mass, and Water % give the best trend & AI insights.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoFillDerived}
                className="px-2.5 py-1 rounded-lg bg-indigo-500/15 border border-indigo-500/35 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-500/25 text-[11px] font-semibold transition-colors cursor-pointer"
                title="Estimate Body Fat Mass, Lean Mass, Water Content & BMR from Weight and Body Fat %"
              >
                ⚡ Auto-fill Derived
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ESSENTIAL_METRICS.map((field) => (
                <div
                  key={field.key}
                  className="bg-surface-50 dark:bg-surface-950 border border-brand-500/25 rounded-xl p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-surface-900 dark:text-surface-100">
                      ★ {field.label}
                    </label>
                    <span className="text-[11px] font-mono text-brand-600 dark:text-brand-400 font-semibold">
                      {field.unit}
                    </span>
                  </div>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder={field.placeholder}
                    value={values[field.key] ?? ''}
                    onChange={(e) => setFieldValue(field.key, e.target.value)}
                    className="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm font-mono rounded-lg px-3 py-1.5 focus:outline-none focus:border-brand-500"
                  />
                  <p className="text-[10px] text-surface-500 dark:text-surface-400 leading-snug">
                    {field.helper}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Secondary / Detailed Metrics */}
          <div className="space-y-3 border-t border-surface-200 dark:border-surface-800 pt-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowAdditional((v) => !v)}
                className="text-xs font-bold uppercase tracking-wider text-surface-600 dark:text-surface-300 hover:text-surface-900 dark:hover:text-surface-100 flex items-center gap-1.5 cursor-pointer"
              >
                <span>{showAdditional ? '▾' : '▸'}</span>
                <span>Additional Metrics (Optional)</span>
              </button>
              <button
                type="button"
                onClick={handleAddCustomRow}
                className="text-xs font-semibold text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
              >
                + Add Custom Metric
              </button>
            </div>

            {showAdditional && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {SECONDARY_METRICS.map((field) => (
                  <div
                    key={field.key}
                    className="bg-surface-50 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl p-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <label className="text-xs font-semibold text-surface-800 dark:text-surface-200 block truncate">
                        {field.label}
                      </label>
                      <span className="text-[10px] text-surface-500 dark:text-surface-400 block truncate">
                        {field.helper}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 w-32">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder={field.placeholder}
                        value={values[field.key] ?? ''}
                        onChange={(e) => setFieldValue(field.key, e.target.value)}
                        className="w-full bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono rounded-lg px-2 py-1.5 text-right focus:outline-none focus:border-brand-500"
                      />
                      <span className="text-[10px] font-mono text-surface-400 w-9 text-left">
                        {field.unit}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Custom Metrics */}
            {customMetrics.length > 0 && (
              <div className="space-y-2 pt-1">
                {customMetrics.map((row, idx) => (
                  <div
                    key={idx}
                    className="flex items-center gap-2 bg-surface-50 dark:bg-surface-950 p-2.5 rounded-xl border border-surface-200 dark:border-surface-800"
                  >
                    <input
                      type="text"
                      placeholder="Metric Name (e.g. Muscle Quality)"
                      value={row.metricName}
                      onChange={(e) => handleCustomChange(idx, 'metricName', e.target.value)}
                      className="flex-1 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-brand-500"
                    />
                    <input
                      type="number"
                      step="any"
                      placeholder="Value"
                      value={row.metricValue}
                      onChange={(e) => handleCustomChange(idx, 'metricValue', e.target.value)}
                      className="w-24 bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs font-mono rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand-500"
                    />
                    <select
                      value={row.metricUnit}
                      onChange={(e) => handleCustomChange(idx, 'metricUnit', e.target.value)}
                      className="bg-white dark:bg-surface-900 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-xs rounded-lg px-2 py-1.5 focus:outline-none focus:border-brand-500"
                    >
                      <option value="kg">kg</option>
                      <option value="%">%</option>
                      <option value="kg/m²">kg/m²</option>
                      <option value="kcal">kcal</option>
                      <option value="ratio">ratio</option>
                      <option value="score">score</option>
                      <option value="level">level</option>
                      <option value="cm">cm</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => handleRemoveCustomRow(idx)}
                      className="inline-flex items-center justify-center p-1.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-600 dark:text-red-400 hover:bg-red-500/25 transition-colors cursor-pointer"
                      title="Remove metric"
                      aria-label="Remove metric"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
              Notes (Optional)
            </label>
            <textarea
              rows={2}
              placeholder="e.g. Fasted morning weigh-in after rest day"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full bg-surface-50 dark:bg-surface-950 border border-surface-300 dark:border-surface-700 text-surface-900 dark:text-surface-100 text-sm rounded-xl px-3 py-2 focus:outline-none focus:border-brand-500"
            />
          </div>

          <div className="flex justify-end gap-3 pt-3 border-t border-surface-200 dark:border-surface-800">
            <button
              type="button"
              onClick={resetAndClose}
              disabled={saving}
              className="px-4 py-2 bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-surface-600 dark:text-surface-300 text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-brand-600 hover:bg-brand-500 text-white text-sm font-semibold rounded-lg shadow-lg shadow-brand-600/20 transition-all flex items-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {saving ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                  Saving...
                </>
              ) : (
                'Save Report'
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
