import axios from 'axios';
import { useAuthStore } from '../stores/authStore';
import { toast } from '../stores/toastStore';
import { demoAdapter } from '../demo/demoData';

const apiClient = axios.create({
  baseURL: '/api/v1',
  timeout: 180000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

let refreshPromise: Promise<string> | null = null;

apiClient.interceptors.request.use((config) => {
  const { token, isDemo } = useAuthStore.getState();
  if (isDemo) {
    config.adapter = demoAdapter;
    return config;
  }
  if (token && token !== 'undefined' && token !== 'null') {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const reqUrl: string = originalRequest?.url || '';

    // Do not intercept 401s on public auth endpoints so auth errors render properly
    if (
      status !== 401 ||
      !originalRequest ||
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/auth/register') ||
      reqUrl.includes('/auth/refresh') ||
      reqUrl.includes('/auth/forgot-password') ||
      reqUrl.includes('/auth/reset-password') ||
      reqUrl.includes('/auth/verify-email/confirm')
    ) {
      return Promise.reject(error);
    }

    if (originalRequest._retry) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = axios
          .post('/api/v1/auth/refresh', {}, { withCredentials: true })
          .then(({ data }) => {
            const newToken: string | undefined = data.accessToken || data.token;
            if (!newToken) {
              throw new Error('Refresh returned no access token');
            }
            const existingUser = useAuthStore.getState().user;
            useAuthStore.getState().setAuth(
              newToken,
              data.user ||
                existingUser || {
                  id: data.id || 'user',
                  email: data.email || '',
                  name: (data.email ? String(data.email).split('@')[0] : undefined) || 'User',
                  emailVerified: Boolean(data.emailVerified),
                }
            );
            return newToken;
          })
          .finally(() => {
            refreshPromise = null;
          });
      }

      const freshToken = await refreshPromise;
      originalRequest.headers.Authorization = `Bearer ${freshToken}`;
      return apiClient(originalRequest);
    } catch (refreshError) {
      useAuthStore.getState().logout();
      if (window.location.pathname !== '/login') {
        toast.error('Your session has expired. Please log in again.', 'Session Expired');
        window.location.href = '/login';
      }
      return Promise.reject(refreshError);
    }
  }
);

export default apiClient;
