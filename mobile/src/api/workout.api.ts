import { apiClient } from './client';

export const workoutApi = {
  getMuscles: () => apiClient.get('/muscles'),
  getExercises: (params?: Record<string, unknown>) => apiClient.get('/exercises', { params }),
  createCustomExercise: (data: Record<string, unknown>) => apiClient.post('/exercises', data),
  getWorkoutPlans: () => apiClient.get('/workout-plans'),
  createWorkoutPlan: (data: Record<string, unknown>) => apiClient.post('/workout-plans', data),
  updateWorkoutPlan: (id: string, data: Record<string, unknown>) => apiClient.put(`/workout-plans/${id}`, data),
  deleteWorkoutPlan: (id: string) => apiClient.delete(`/workout-plans/${id}`),
  startWorkoutSession: (data: Record<string, unknown>) => apiClient.post('/workout-sessions', data),
  updateWorkoutSession: (id: string, data: Record<string, unknown>) => apiClient.put(`/workout-sessions/${id}`, data),
  logExerciseSet: (sessionId: string, data: Record<string, unknown>) =>
    apiClient.post(`/workout-sessions/${sessionId}/sets`, data),
  updateExerciseSet: (sessionId: string, setId: string, data: Record<string, unknown>) =>
    apiClient.put(`/workout-sessions/${sessionId}/sets/${setId}`, data),
  deleteExerciseSet: (sessionId: string, setId: string) =>
    apiClient.delete(`/workout-sessions/${sessionId}/sets/${setId}`),
  getWorkoutSessions: (params?: Record<string, unknown>) =>
    apiClient.get('/workout-sessions', { params: { sort: 'startedAt,desc', ...params } }),
  deleteSession: (id: string) => apiClient.delete(`/workout-sessions/${id}`),
};
