import { apiClient } from './client';

export interface MobileImageAsset {
  uri: string;
  name?: string;
  type?: string;
}

export interface BodyCompConfirmItem {
  metricName: string;
  metricValue: number;
  metricUnit: string;
  confidence?: number;
}

export const getLocalDateString = (): string => {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

export const aiApi = {
  async uploadBodyCompScan(asset: MobileImageAsset, reportType = 'INBODY') {
    const formData = new FormData();
    formData.append('file', {
      uri: asset.uri,
      name: asset.name || 'scan.jpg',
      type: asset.type || 'image/jpeg',
    } as unknown as Blob);
    formData.append('reportType', reportType.toUpperCase());
    const response = await apiClient.post('/body-composition/reports/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    return response.data;
  },

  async confirmBodyCompScan(
    id: string,
    measurements: BodyCompConfirmItem[],
    reportType = 'INBODY',
    reportDate?: string
  ) {
    const response = await apiClient.put(`/body-composition/reports/${id}/confirm`, {
      reportDate: reportDate || getLocalDateString(),
      reportType: reportType.toUpperCase(),
      measurements,
    });
    return response.data;
  },

  async analyzeProgress(params: Record<string, unknown> = { timeframeDays: 30 }) {
    const response = await apiClient.post('/ai/analyze-progress', params, { timeout: 120000 });
    return response.data;
  },

  async estimateMealPhoto(asset: MobileImageAsset) {
    const formData = new FormData();
    formData.append('file', {
      uri: asset.uri,
      name: asset.name || 'meal.jpg',
      type: asset.type || 'image/jpeg',
    } as unknown as Blob);
    const response = await apiClient.post('/ai/estimate-meal', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 120000,
    });
    return response.data;
  },

  async getAIInsights() {
    const response = await apiClient.get('/ai/insights');
    return response.data;
  },

  async dismissAIInsight(id: string) {
    const response = await apiClient.put(`/ai/insights/${id}/dismiss`);
    return response.data;
  },
};
