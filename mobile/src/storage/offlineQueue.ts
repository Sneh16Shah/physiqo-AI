import AsyncStorage from '@react-native-async-storage/async-storage';
import { workoutApi } from '../api/workout.api';

const OFFLINE_SETS_KEY = 'physiqo_offline_workout_sets';

export interface QueuedSetItem {
  id: string;
  sessionId: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export const offlineQueue = {
  async getQueuedSets(): Promise<QueuedSetItem[]> {
    try {
      const raw = await AsyncStorage.getItem(OFFLINE_SETS_KEY);
      return raw ? (JSON.parse(raw) as QueuedSetItem[]) : [];
    } catch {
      return [];
    }
  },

  async enqueueSet(sessionId: string, payload: Record<string, unknown>): Promise<void> {
    const existing = await this.getQueuedSets();
    existing.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sessionId,
      payload,
      createdAt: new Date().toISOString(),
    });
    await AsyncStorage.setItem(OFFLINE_SETS_KEY, JSON.stringify(existing));
  },

  async flushQueuedSets(): Promise<{ synced: number; remaining: number }> {
    const queue = await this.getQueuedSets();
    if (queue.length === 0) {
      return { synced: 0, remaining: 0 };
    }

    const remaining: QueuedSetItem[] = [];
    let synced = 0;

    for (const item of queue) {
      try {
        await workoutApi.logExerciseSet(item.sessionId, item.payload);
        synced += 1;
      } catch {
        remaining.push(item);
      }
    }

    await AsyncStorage.setItem(OFFLINE_SETS_KEY, JSON.stringify(remaining));
    return { synced, remaining: remaining.length };
  },
};
