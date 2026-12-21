import apiClient from './client';

export const workoutApi = {
  getMuscles: async () => apiClient.get('/muscles'),
  getExercises: async (params?: any) => apiClient.get('/exercises', { params }),
  getExerciseById: async (id: string) => apiClient.get(`/exercises/${id}`),
  createCustomExercise: async (data: any) => apiClient.post('/exercises', data),
  updateCustomExercise: async (id: string, data: any) => apiClient.put(`/exercises/${id}`, data),
  deleteCustomExercise: async (id: string) => apiClient.delete(`/exercises/${id}`),
  getWorkoutPlans: async () => apiClient.get('/workout-plans'),
  getWorkoutPlanById: async (id: string) => apiClient.get(`/workout-plans/${id}`),
  createWorkoutPlan: async (data: any) => apiClient.post('/workout-plans', data),
  updateWorkoutPlan: async (id: string, data: any) => apiClient.put(`/workout-plans/${id}`, data),
  deleteWorkoutPlan: async (id: string) => apiClient.delete(`/workout-plans/${id}`),
  startWorkoutSession: async (data: any, options?: { idempotencyKey?: string }) =>
    apiClient.post(
      '/workout-sessions',
      data,
      options?.idempotencyKey
        ? { headers: { 'Idempotency-Key': options.idempotencyKey } }
        : undefined
    ),
  updateWorkoutSession: async (id: string, data: any) => apiClient.put(`/workout-sessions/${id}`, data),
  logExerciseSet: async (sessionId: string, data: any) => apiClient.post(`/workout-sessions/${sessionId}/sets`, data),
  updateExerciseSet: async (sessionId: string, setId: string, data: any) =>
    apiClient.put(`/workout-sessions/${sessionId}/sets/${setId}`, data),
  deleteExerciseSet: async (sessionId: string, setId: string) =>
    apiClient.delete(`/workout-sessions/${sessionId}/sets/${setId}`),
  getWorkoutSessions: async (params?: any) =>
    apiClient.get('/workout-sessions', { params: { sort: 'startedAt,desc', ...params } }),
  getAllWorkoutSessions: async (params?: any) => {
    const all: any[] = [];
    const pageSize = 100;
    let cursor: string | undefined;
    let page = 0;

    while (true) {
      const reqParams: Record<string, any> = {
        sort: 'startedAt,desc',
        size: pageSize,
        ...params,
      };
      if (cursor) {
        reqParams.cursor = cursor;
      } else {
        reqParams.page = page;
      }

      const res = await apiClient.get('/workout-sessions', { params: reqParams });
      const data = res.data;
      const items = Array.isArray(data?.content) ? data.content : Array.isArray(data) ? data : [];
      all.push(...items);

      const hasMore =
        typeof data?.hasMore === 'boolean'
          ? data.hasMore
          : typeof data?.last === 'boolean'
          ? !data.last
          : items.length === pageSize;

      if (!hasMore || items.length === 0) break;

      if (data?.nextCursor) {
        if (data.nextCursor === cursor) break;
        cursor = data.nextCursor;
      } else {
        page += 1;
      }
    }

    return all;
  },
  getWorkoutAnalytics: async (params?: any) => apiClient.get('/workout-sessions/analytics', { params }),
  deleteSession: async (id: string) => apiClient.delete(`/workout-sessions/${id}`),
};
