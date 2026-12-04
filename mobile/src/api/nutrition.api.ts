import { apiClient } from './client';

export const nutritionApi = {
  getFoods: (params?: Record<string, unknown>) => apiClient.get('/foods', { params }),
  createCustomFood: (data: Record<string, unknown>) => apiClient.post('/foods', data),
  getMeals: (date?: string) => apiClient.get('/meals', { params: { date } }),
  createMeal: (data: Record<string, unknown>) => apiClient.post('/meals', data),
  updateMeal: (id: string, data: Record<string, unknown>) => apiClient.put(`/meals/${id}`, data),
  deleteMeal: (id: string) => apiClient.delete(`/meals/${id}`),
  getDailySummary: (date?: string) => apiClient.get('/meals/daily-summary', { params: { date } }),
  getCurrentGoal: () => apiClient.get('/nutrition-goals/current'),
  setGoal: (data: Record<string, unknown>) => apiClient.post('/nutrition-goals', data),
};
