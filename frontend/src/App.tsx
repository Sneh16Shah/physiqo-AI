import { useEffect } from 'react';
import axios from 'axios';
import AppRoutes from './routes';
import { ToastContainer } from './components/common/ToastContainer';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { useAuthStore } from './stores/authStore';

function App() {
  useEffect(() => {
    const { isInitializing, isDemo, token, user, setAuth, logout, finishInit } = useAuthStore.getState();
    if (!isInitializing || token || isDemo) {
      if (isInitializing) finishInit();
      return;
    }

    axios
      .post('/api/v1/auth/refresh', {}, { withCredentials: true })
      .then(({ data }) => {
        const newToken: string | undefined = data.accessToken || data.token;
        if (!newToken) {
          logout();
          return;
        }
        setAuth(
          newToken,
          user || {
            id: data.id || 'user',
            email: data.email || '',
            name: (data.email ? String(data.email).split('@')[0] : undefined) || 'User',
            emailVerified: Boolean(data.emailVerified),
          }
        );
      })
      .catch(() => {
        logout();
      });
  }, []);

  return (
    <ErrorBoundary>
      <ToastContainer />
      <AppRoutes />
    </ErrorBoundary>
  );
}

export default App;
