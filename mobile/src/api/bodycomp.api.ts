import { apiClient } from './client';

export const bodyCompApi = {
  createReport: (data: Record<string, unknown>) => apiClient.post('/body-composition/reports', data),
  getReports: (params?: { page?: number; size?: number; sort?: string }) =>
    apiClient.get('/body-composition/reports', { params }),
  deleteReport: (id: string) => apiClient.delete(`/body-composition/reports/${id}`),
  getTrends: () => apiClient.get('/body-composition/trends'),
  createBodyMeasurement: (data: Record<string, unknown>) => apiClient.post('/body-measurements', data),
  getBodyMeasurements: (params?: Record<string, unknown>) => apiClient.get('/body-measurements', { params }),
  deleteBodyMeasurement: (id: string) => apiClient.delete(`/body-measurements/${id}`),
};
