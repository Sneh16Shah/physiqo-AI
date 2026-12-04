import React, { useState, useEffect, useCallback } from 'react';
import { aiApi } from '../../../api/ai.api';
import { toast } from '../../../stores/toastStore';

interface Insight {
  id: string;
  insightType?: string;
  type?: string;
  content?: string;
  message?: string;
  confidence?: number;
  createdAt?: string;
}

export const AIInsights: React.FC = () => {
  const [insights, setInsights] = useState<Insight[]>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  const fetchInsights = useCallback(async () => {
    try {
      const data = await aiApi.getAIInsights();
      const list = Array.isArray(data) ? data : data?.insights || [];
      setInsights(list);
    } catch {
      setInsights([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchInsights();
  }, [fetchInsights]);

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      await aiApi.analyzeProgress({ timeframeDays: 30 });
      await fetchInsights();
      toast.success('AI insights updated from your recent activity.', 'Insights Ready');
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        'Could not generate insights yet. Log at least one workout, meal, or scan first.';
      toast.error(msg, 'Analysis Unavailable');
    } finally {
      setGenerating(false);
    }
  };

  const handleDismiss = async (id: string) => {
    try {
      await aiApi.dismissAIInsight(id);
      setInsights((prev) => prev.filter((insight) => insight.id !== id));
    } catch {
      toast.error('Failed to dismiss insight.', 'Error');
    }
  };

  if (loading) {
    return (
      <div className="panel animate-pulse p-6">
        <div className="mb-4 h-6 w-1/3 rounded bg-surface-100 dark:bg-surface-800" />
        <div className="h-20 rounded bg-surface-100 dark:bg-surface-800" />
      </div>
    );
  }

  return (
    <div className="panel p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="flex items-center text-lg font-semibold text-surface-900 dark:text-surface-100">
          <svg
            className="mr-2 h-5 w-5 text-brand-600 dark:text-brand-400"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={1.75}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
          </svg>
          AI Progress Insights
        </h2>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating}
          className="inline-flex items-center gap-1.5 rounded-lg border border-brand-500/30 bg-brand-500/10 px-3 py-1.5 text-xs font-semibold text-brand-700 hover:bg-brand-500/20 disabled:opacity-50 dark:text-brand-400 cursor-pointer"
        >
          {generating ? 'Analyzing...' : 'Generate Insights'}
        </button>
      </div>

      {insights.length === 0 ? (
        <div className="rounded-lg border border-dashed border-surface-200 bg-surface-50 p-4 text-sm text-surface-500 dark:border-surface-800 dark:bg-surface-950 dark:text-surface-400">
          No active AI insights yet. Click &ldquo;Generate Insights&rdquo; to analyze your last 30 days of workouts, meals, and body scans.
        </div>
      ) : (
        <div className="space-y-3">
          {insights.map((insight) => {
            const label = (insight.insightType || insight.type || 'INSIGHT').replace(/_/g, ' ');
            const text = insight.content || insight.message || '';
            return (
              <div
                key={insight.id}
                className="flex items-start justify-between gap-3 rounded-lg border border-surface-100 bg-surface-50 p-4 dark:border-surface-800 dark:bg-surface-950"
              >
                <div>
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-400">
                    {label}
                  </span>
                  <p className="text-sm text-surface-700 dark:text-surface-200">{text}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDismiss(insight.id)}
                  className="shrink-0 rounded-lg p-1 text-surface-400 hover:bg-surface-200 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-100 cursor-pointer"
                  title="Dismiss"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
