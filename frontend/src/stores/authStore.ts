import { create } from 'zustand';

export interface User {
  id: string;
  email: string;
  name: string;
  emailVerified?: boolean;
  preferences?: {
    unitSystem: 'metric' | 'imperial';
  };
  avatarUrl?: string;
}

interface AuthState {
  token: string | null;
  user: User | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  setAuth: (token: string, user: User) => void;
  setUser: (user: User) => void;
  finishInit: () => void;
  logout: () => void;
}

const getStoredUser = (): User | null => {
  try {
    // Scrub any legacy tokens from localStorage for XSS defense
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    const item = localStorage.getItem('user');
    return item ? JSON.parse(item) : null;
  } catch {
    localStorage.removeItem('user');
    return null;
  }
};

const initialUser = getStoredUser();

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: initialUser,
  isAuthenticated: false,
  isInitializing: Boolean(initialUser),
  setAuth: (token, user) => {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    localStorage.setItem('user', JSON.stringify(user));
    set({
      token,
      user,
      isAuthenticated: true,
      isInitializing: false,
    });
  },
  setUser: (user) => {
    localStorage.setItem('user', JSON.stringify(user));
    set({ user });
  },
  finishInit: () => set({ isInitializing: false }),
  logout: () => {
    localStorage.removeItem('token');
    localStorage.removeItem('refreshToken');
    localStorage.removeItem('user');
    set({ token: null, user: null, isAuthenticated: false, isInitializing: false });
  },
}));
