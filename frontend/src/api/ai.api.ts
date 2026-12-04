import apiClient from './client';

export interface BodyCompConfirmItem {
  metricName: string;
  metricValue: number;
  metricUnit: string;
  confidence?: number;
}

const getLocalDateString = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const inferUnit = (key: string): string => {
  if (key.includes('pct') || key.includes('percent')) return '%';
  if (key === 'bmi') return 'kg/m²';
  if (key.includes('bmr')) return 'kcal';
  if (key.includes('score')) return 'score';
  if (key.includes('ratio') || key.includes('rate')) return 'ratio';
  if (key.includes('visceral')) return 'level';
  if (key.includes('height')) return 'cm';
  return 'kg';
};

export const aiApi = {
  uploadBodyCompScan: async (file: File, reportType: string) => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('reportType', reportType.toUpperCase());
    const response = await apiClient.post('/body-composition/reports/upload', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  confirmBodyCompScan: async (
    id: string,
    measurements: BodyCompConfirmItem[] | Record<string, any>,
    reportType = 'INBODY',
    reportDate?: string
  ) => {
    const formattedMeasurements = Array.isArray(measurements)
      ? measurements.map((item) => ({
          metricName: item.metricName,
          metricValue: typeof item.metricValue === 'number' ? item.metricValue : parseFloat(String(item.metricValue)) || 0,
          metricUnit: item.metricUnit || inferUnit(item.metricName),
          confidence: item.confidence,
        }))
      : Object.entries(measurements).map(([key, val]) => ({
          metricName: key,
          metricValue: typeof val === 'number' ? val : parseFloat(String(val)) || 0,
          metricUnit: inferUnit(key),
        }));

    const response = await apiClient.put(`/body-composition/reports/${id}/confirm`, {
      reportDate: reportDate || getLocalDateString(),
      reportType: reportType.toUpperCase(),
      measurements: formattedMeasurements,
    });
    return response.data;
  },

  analyzeProgress: async (params: Record<string, any> = { timeframeDays: 30 }) => {
    const response = await apiClient.post('/ai/analyze-progress', params);
    return response.data;
  },

  estimateMealPhoto: async (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post('/ai/estimate-meal', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  getAIInsights: async () => {
    const response = await apiClient.get('/ai/insights');
    return response.data;
  },

  dismissAIInsight: async (id: string) => {
    const response = await apiClient.put(`/ai/insights/${id}/dismiss`);
    return response.data;
  },
};
