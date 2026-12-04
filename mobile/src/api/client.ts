import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { secureStorage } from '../storage/secureStorage';
import { useAuthStore } from '../stores/authStore';
import { AuthResponse } from '../types/auth';

interface RetriableConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

export const apiClient = axios.create({
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
    'X-Client-Type': 'mobile',
  },
});

apiClient.interceptors.request.use((config) => {
  const { accessToken, apiBaseUrl } = useAuthStore.getState();
  config.baseURL = apiBaseUrl;
  config.headers = config.headers ?? {};
  config.headers['X-Client-Type'] = 'mobile';

  if (accessToken && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

async function performTokenRefresh(): Promise<string | null> {
  const refreshToken = await secureStorage.getRefreshToken();
  if (!refreshToken) {
    return null;
  }

  const { apiBaseUrl } = useAuthStore.getState();
  const response = await axios.post<AuthResponse>(
    `${apiBaseUrl}/auth/refresh`,
    { refreshToken },
    {
      timeout: 15000,
      headers: {
        'Content-Type': 'application/json',
        'X-Client-Type': 'mobile',
      },
    }
  );

  const data = response.data;
  if (!data?.accessToken) {
    return null;
  }

  await useAuthStore.getState().setAuth(data.accessToken, data.refreshToken, data.user);
  return data.accessToken;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetriableConfig | undefined;
    if (!originalRequest || error.response?.status !== 401 || originalRequest._retry) {
      return Promise.reject(error);
    }

    const url = originalRequest.url || '';
    if (
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/refresh')
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      if (!refreshPromise) {
        refreshPromise = performTokenRefresh().finally(() => {
          refreshPromise = null;
        });
      }

      const newAccessToken = await refreshPromise;
      if (!newAccessToken) {
        await useAuthStore.getState().clearAuth();
        return Promise.reject(error);
      }

      originalRequest.headers = originalRequest.headers ?? {};
      originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
      return apiClient(originalRequest);
    } catch (refreshError) {
      await useAuthStore.getState().clearAuth();
      return Promise.reject(refreshError);
    }
  }
);
