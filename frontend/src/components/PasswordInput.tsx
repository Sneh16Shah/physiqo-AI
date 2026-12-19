import React, { useState, useEffect, useRef } from 'react';

interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  revealDurationSeconds?: number;
}

export const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className = 'input-field', revealDurationSeconds = 7, ...props }, ref) => {
    const [visible, setVisible] = useState(false);
    const [secondsLeft, setSecondsLeft] = useState(0);
    const timerRef = useRef<number | null>(null);
    const tickRef = useRef<number | null>(null);

    const clearTimers = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (tickRef.current !== null) {
        window.clearInterval(tickRef.current);
        tickRef.current = null;
      }
    };

    const hidePassword = () => {
      clearTimers();
      setVisible(false);
      setSecondsLeft(0);
    };

    const toggleVisibility = () => {
      if (visible) {
        hidePassword();
        return;
      }
      clearTimers();
      setVisible(true);
      setSecondsLeft(revealDurationSeconds);

      tickRef.current = window.setInterval(() => {
        setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
      }, 1000);

      timerRef.current = window.setTimeout(() => {
        hidePassword();
      }, revealDurationSeconds * 1000);
    };

    useEffect(() => {
      return () => clearTimers();
    }, []);

    return (
      <div className="relative">
        <input
          ref={ref}
          type={visible ? 'text' : 'password'}
          autoComplete={props.autoComplete ?? 'current-password'}
          className={`${className} pr-16`}
          {...props}
        />
        <div className="absolute inset-y-0 right-0 flex items-center gap-1 pr-2">
          {visible && secondsLeft > 0 && (
            <span
              className="text-[10px] font-mono text-surface-400 select-none"
              aria-live="polite"
            >
              {secondsLeft}s
            </span>
          )}
          <button
            type="button"
            onClick={toggleVisibility}
            aria-label={visible ? 'Hide password' : `Show password for ${revealDurationSeconds} seconds`}
            title={visible ? 'Hide password' : `Show for ${revealDurationSeconds}s`}
            className="rounded-md p-1.5 text-surface-400 hover:bg-surface-100 hover:text-surface-700 dark:hover:bg-surface-800 dark:hover:text-surface-200 cursor-pointer"
          >
            {visible ? (
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"
                />
              </svg>
            ) : (
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z"
                />
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            )}
          </button>
        </div>
      </div>
    );
  }
);

PasswordInput.displayName = 'PasswordInput';
