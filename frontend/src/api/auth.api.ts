import apiClient from './client';

export const authApi = {
  login: async (data: any) => apiClient.post('/auth/login', data),
  register: async (data: any) => apiClient.post('/auth/register', data),
  refresh: async () => apiClient.post('/auth/refresh', {}),
  logout: async () => apiClient.post('/auth/logout', {}),
  getMe: async () => apiClient.get('/auth/me'),
  changePassword: async (data: any) => apiClient.post('/auth/change-password', data),
  forgotPassword: async (email: string) => apiClient.post('/auth/forgot-password', { email }),
  resetPassword: async (token: string, newPassword: string) =>
    apiClient.post('/auth/reset-password', { token, newPassword }),
  requestEmailVerification: async () => apiClient.post('/auth/verify-email/request'),
  confirmEmailVerification: async (token: string) =>
    apiClient.post('/auth/verify-email/confirm', { token }),
};
