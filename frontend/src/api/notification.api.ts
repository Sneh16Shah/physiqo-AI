import apiClient from './client';

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  is_read: boolean;
  action_url?: string;
  created_at: string;
}

export interface NotificationFilterParams {
  unread_only?: boolean;
  limit?: number;
  page?: number;
}

const normalizeNotification = (raw: any): AppNotification => ({
  id: raw.id,
  type: raw.type || 'INFO',
  title: raw.title || 'Notification',
  message: raw.message || raw.content || '',
  is_read: Boolean(raw.isRead ?? raw.is_read),
  action_url: raw.actionUrl ?? raw.action_url ?? undefined,
  created_at: raw.createdAt ?? raw.created_at ?? new Date().toISOString(),
});

export const notificationApi = {
  getNotifications: async (params?: NotificationFilterParams) => {
    const queryParams: Record<string, any> = {};
    if (params?.unread_only != null) queryParams.unreadOnly = params.unread_only;
    if (params?.limit != null) queryParams.limit = params.limit;

    const response = await apiClient.get('/notifications', { params: queryParams });
    const rawList = Array.isArray(response.data) ? response.data : response.data?.items || [];
    return rawList.map(normalizeNotification);
  },

  markNotificationRead: async (id: string) => {
    const response = await apiClient.put(`/notifications/${id}/read`);
    return response.data;
  },

  markAllNotificationsRead: async () => {
    const response = await apiClient.put('/notifications/read-all');
    return response.data;
  },
};
