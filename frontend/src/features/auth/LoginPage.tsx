import React, { useState, useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { useAuthStore } from '../../stores/authStore';
import { authApi } from '../../api/auth.api';
import { profileApi } from '../../api/profile.api';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { toast } from '../../stores/toastStore';
import { PasswordInput } from '../../components/PasswordInput';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type LoginForm = z.infer<typeof loginSchema>;

const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const setAuth = useAuthStore((state) => state.setAuth);
  const [apiError, setApiError] = useState<string | null>(null);

  // Forgot / Reset Password Modal State
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'confirm'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tokenFromUrl = params.get('resetToken');
    if (tokenFromUrl && tokenFromUrl.trim().length >= 20) {
      setResetToken(tokenFromUrl.trim());
      setResetStep('confirm');
      setIsResetModalOpen(true);
      // Remove token from URL bar & history immediately to prevent referrer leakage
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [location.search]);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginForm>({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data: LoginForm) => {
    setApiError(null);
    try {
      const response = await authApi.login(data);
      const resData = response.data;

      const token = resData.accessToken || resData.token;
      const user = {
        id: resData.id || resData.userId || resData.user?.id || 'user-id',
        email: resData.email || resData.user?.email || data.email,
        name: resData.name || resData.user?.name || data.email.split('@')[0],
        emailVerified: Boolean(resData.emailVerified),
      };

      if (!token) {
        throw new Error('No access token returned from server');
      }

      setAuth(token, user);
      try {
        const profileRes = await profileApi.getProfile();
        const prof = profileRes?.data;
        if (prof) {
          setAuth(token, {
            ...user,
            id: prof.userId || user.id,
            name: prof.displayName || user.name,
            avatarUrl: prof.avatarUrl || undefined,
            preferences: {
              unitSystem: prof.unitPreference === 'IMPERIAL' ? 'imperial' : 'metric',
            },
          });
        }
      } catch {
        // Non-blocking: user already authenticated with base claims
      }
      toast.success('Welcome back!', 'Logged in successfully');
      navigate('/');
    } catch (error: any) {
      let errMsg = 'Invalid email or password. Please check your credentials.';
      const resData = error.response?.data;

      if (resData?.details && Array.isArray(resData.details) && resData.details.length > 0) {
        errMsg = resData.details.map((d: any) => `${d.field ? d.field + ': ' : ''}${d.issue}`).join(' | ');
      } else if (resData?.message) {
        errMsg = resData.message;
      }

      setApiError(errMsg);
      toast.error(errMsg, 'Login Failed');
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail.trim()) return;
    setResetSubmitting(true);
    try {
      await authApi.forgotPassword(resetEmail.trim());
      toast.success('If an account exists, a reset token has been issued.', 'Reset Requested');
      setResetStep('confirm');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Could not process reset request.', 'Error');
    } finally {
      setResetSubmitting(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (resetNewPassword.length < 8) {
      toast.error('Password must be at least 8 characters.', 'Validation Error');
      return;
    }
    setResetSubmitting(true);
    try {
      await authApi.resetPassword(resetToken.trim(), resetNewPassword);
      toast.success('Your password has been reset. You can sign in now.', 'Password Reset');
      setIsResetModalOpen(false);
      setResetStep('request');
      setResetToken('');
      setResetNewPassword('');
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Invalid or expired reset token.', 'Reset Failed');
    } finally {
      setResetSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-surface-50 p-4 dark:bg-surface-950">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-brand-500/10 via-transparent to-transparent dark:from-brand-500/15"
        aria-hidden
      />
      <div className="relative w-full max-w-md rounded-2xl border border-surface-200 bg-white p-8 shadow-sm dark:border-surface-800 dark:bg-surface-900 dark:shadow-xl">
        <div className="mb-8 text-center">
          <p className="text-2xl font-bold tracking-tight text-surface-900 dark:text-surface-100">
            Physiq<span className="text-brand-600 dark:text-brand-400">Lab</span>
          </p>
          <h1 className="mt-3 text-lg font-semibold text-surface-800 dark:text-surface-200">Welcome back</h1>
          <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">Sign in to continue training</p>
        </div>

        {apiError && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/50 dark:bg-red-950/80 dark:text-red-200">
            <svg className="mt-0.5 h-5 w-5 shrink-0 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div className="flex-1">
              <p className="mb-0.5 font-medium">Authentication failed</p>
              <p className="text-xs opacity-90">{apiError}</p>
            </div>
            <button type="button" onClick={() => setApiError(null)} className="p-0.5 text-red-500 hover:text-red-700 dark:hover:text-red-200">
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label className="mb-1 block text-sm font-medium text-surface-700 dark:text-surface-300">Email</label>
            <input
              type="email"
              {...register('email')}
              className="input-field"
              placeholder="you@example.com"
            />
            {errors.email && <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>}
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-sm font-medium text-surface-700 dark:text-surface-300">Password</label>
              <button
                type="button"
                onClick={() => {
                  setResetStep('request');
                  setIsResetModalOpen(true);
                }}
                className="text-xs font-medium text-brand-700 hover:underline dark:text-brand-400 cursor-pointer"
              >
                Forgot password?
              </button>
            </div>
            <PasswordInput
              {...register('password')}
              className="input-field"
              placeholder="••••••••"
              revealDurationSeconds={7}
            />
            {errors.password && <p className="mt-1 text-xs text-red-500">{errors.password.message}</p>}
          </div>
          <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
            {isSubmitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-surface-500 dark:text-surface-400">
          Don&apos;t have an account?{' '}
          <Link to="/register" className="font-medium text-brand-700 hover:underline dark:text-brand-400">
            Sign up
          </Link>
        </p>
      </div>

      {isResetModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setIsResetModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-surface-200 bg-white p-6 shadow-2xl dark:border-surface-800 dark:bg-surface-900 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100">Reset Password</h2>
              <button
                type="button"
                onClick={() => setIsResetModalOpen(false)}
                className="text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 cursor-pointer"
              >
                ✕
              </button>
            </div>

            {resetStep === 'request' ? (
              <form onSubmit={handleRequestReset} className="space-y-4">
                <p className="text-xs text-surface-600 dark:text-surface-400">
                  Enter your account email to request a 30-minute single-use password reset token.
                </p>
                <input
                  type="email"
                  required
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="input-field"
                />
                <div className="flex justify-between items-center pt-1">
                  <button
                    type="button"
                    onClick={() => setResetStep('confirm')}
                    className="text-xs text-brand-700 dark:text-brand-400 hover:underline cursor-pointer"
                  >
                    Already have a token?
                  </button>
                  <button type="submit" disabled={resetSubmitting} className="btn-primary cursor-pointer">
                    {resetSubmitting ? 'Sending...' : 'Request Reset Token'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">Reset Token</label>
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste single-use reset token"
                    className="input-field font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-surface-700 dark:text-surface-300 mb-1">New Password</label>
                  <PasswordInput
                    required
                    minLength={8}
                    maxLength={72}
                    autoComplete="new-password"
                    value={resetNewPassword}
                    onChange={(e) => setResetNewPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="input-field"
                    revealDurationSeconds={7}
                  />
                </div>
                <div className="flex justify-between items-center pt-1">
                  <button
                    type="button"
                    onClick={() => setResetStep('request')}
                    className="text-xs text-surface-600 dark:text-surface-400 hover:underline cursor-pointer"
                  >
                    Back
                  </button>
                  <button type="submit" disabled={resetSubmitting} className="btn-primary cursor-pointer">
                    {resetSubmitting ? 'Resetting...' : 'Reset Password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default LoginPage;
