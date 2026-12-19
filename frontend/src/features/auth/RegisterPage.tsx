import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { authApi } from '../../api/auth.api';
import { useNavigate, Link } from 'react-router-dom';
import { toast } from '../../stores/toastStore';
import { PasswordInput } from '../../components/PasswordInput';

const registerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type RegisterForm = z.infer<typeof registerSchema>;

const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const [apiError, setApiError] = useState<string | null>(null);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
  });

  const onSubmit = async (data: RegisterForm) => {
    setApiError(null);
    try {
      await authApi.register(data);
      toast.success('Account created successfully! Please sign in.', 'Registration Complete');
      navigate('/login');
    } catch (error: any) {
      console.error('Registration failed', error);

      let errMsg = error.response
        ? `Registration failed (${error.response.status}).`
        : 'Registration failed. Could not reach the server — is the backend running?';
      const resData = error.response?.data;

      if (resData?.details && Array.isArray(resData.details) && resData.details.length > 0) {
        errMsg = resData.details.map((d: any) => `${d.field ? d.field + ': ' : ''}${d.issue}`).join(' | ');
      } else if (resData?.message) {
        errMsg = resData.message;
      }

      setApiError(errMsg);
      toast.error(errMsg, 'Registration Failed');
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
          <h1 className="mt-3 text-lg font-semibold text-surface-800 dark:text-surface-200">Create your account</h1>
          <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">Start tracking composition, training, and nutrition</p>
        </div>

        {apiError && (
          <div className="mb-5 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-500/50 dark:bg-red-950/80 dark:text-red-200">
            <svg className="mt-0.5 h-5 w-5 shrink-0 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <div className="flex-1">
              <p className="mb-0.5 font-medium">Registration error</p>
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
            <label className="mb-1 block text-sm font-medium text-surface-700 dark:text-surface-300">Name</label>
            <input type="text" {...register('name')} className="input-field" placeholder="Jordan Lee" />
            {errors.name && <p className="mt-1 text-xs text-red-500">{errors.name.message}</p>}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-surface-700 dark:text-surface-300">Email</label>
            <input type="email" {...register('email')} className="input-field" placeholder="you@example.com" />
            {errors.email && <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>}
          </div>
          <div>
            <label className="mb-1 block text-sm font-medium text-surface-700 dark:text-surface-300">Password</label>
            <PasswordInput
              {...register('password')}
              className="input-field"
              autoComplete="new-password"
              placeholder="At least 8 characters"
              revealDurationSeconds={7}
            />
            {errors.password && <p className="mt-1 text-xs text-red-500">{errors.password.message}</p>}
          </div>
          <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
            {isSubmitting ? 'Creating account…' : 'Sign up'}
          </button>
        </form>
        <p className="mt-5 text-center text-sm text-surface-500 dark:text-surface-400">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-brand-700 hover:underline dark:text-brand-400">
            Log in
          </Link>
        </p>
      </div>
    </div>
  );
};

export default RegisterPage;
