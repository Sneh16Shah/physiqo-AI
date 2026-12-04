import React, { useState, useEffect } from 'react';
import { aiApi } from '../../../api/ai.api';

interface Insight {
  id: string;
  type: string;
  message: string;
  actionUrl?: string;
  actionText?: string;
}

export const AIInsights: React.FC = () => {
  const [insights, setInsights] = useState<Insight[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchInsights();
  }, []);

  const fetchInsights = async () => {
    try {
      const data = await aiApi.getAIInsights();
      setInsights(data.insights || []);
    } catch (error) {
      console.error('Failed to fetch AI insights:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleDismiss = async (id: string) => {
    try {
      await aiApi.dismissAIInsight(id);
      setInsights((prev) => prev.filter((insight) => insight.id !== id));
    } catch (error) {
      console.error('Failed to dismiss insight:', error);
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

  if (insights.length === 0) {
    return null;
  }

  return (
    <div className="panel p-6">
      <h2 className="mb-4 flex items-center text-lg font-semibold text-surface-900 dark:text-surface-100">
        <svg className="mr-2 h-5 w-5 text-brand-600 dark:text-brand-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
        </svg>
        Insights
      </h2>
      <div className="space-y-3">
        {insights.map((insight) => (
          <div
            key={insight.id}
            className="flex items-start justify-between gap-3 rounded-lg border border-surface-100 bg-surface-50 p-4 dark:border-surface-800 dark:bg-surface-950"
          >
            <div>
              <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-brand-700 dark:text-brand-400">
                {insight.type.replace(/_/g, ' ')}
              </span>
              <p className="text-sm text-surface-700 dark:text-surface-200">{insight.message}</p>
              {insight.actionUrl && (
                <a
                  href={insight.actionUrl}
                  className="mt-2 inline-block text-sm font-medium text-brand-700 hover:underline dark:text-brand-400"
                >
                  {insight.actionText || 'Take action'} →
                </a>
              )}
            </div>
            <button
              type="button"
              onClick={() => handleDismiss(insight.id)}
              className="shrink-0 rounded-lg p-1 text-surface-400 hover:bg-surface-200 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-100"
              title="Dismiss"
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
