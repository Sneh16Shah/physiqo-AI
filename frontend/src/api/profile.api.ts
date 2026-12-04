import apiClient from './client';

export const profileApi = {
  getProfile: async () => apiClient.get('/profile'),
  updateProfile: async (data: any) => apiClient.put('/profile', data),
  uploadAvatar: async (data: FormData) =>
    apiClient.post('/profile/avatar', data, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
};
