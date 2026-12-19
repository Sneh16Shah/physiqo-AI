import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useAuthStore } from '../../stores/authStore';
import { profileApi } from '../../api/profile.api';
import { authApi } from '../../api/auth.api';
import apiClient from '../../api/client';
import { toast } from '../../stores/toastStore';
import { PasswordInput } from '../../components/PasswordInput';

interface ProfileFormValues {
  displayName: string;
  unitPreference: 'METRIC' | 'IMPERIAL';
  heightCm: string;
  dateOfBirth: string;
  gender: string;
  activityLevel: string;
  fitnessGoal: string;
  timezone: string;
}

const ProfilePage: React.FC = () => {
  const { user, setAuth } = useAuthStore();
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(user?.avatarUrl);
  const [avatarBlobUrl, setAvatarBlobUrl] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | undefined;

    if (!avatarUrl) {
      setAvatarBlobUrl(undefined);
      return;
    }
    if (avatarUrl.startsWith('blob:') || avatarUrl.startsWith('data:')) {
      setAvatarBlobUrl(avatarUrl);
      return;
    }

    const requestPath = avatarUrl.startsWith('/api/v1') ? avatarUrl.slice('/api/v1'.length) : avatarUrl;
    apiClient
      .get(requestPath, { responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(res.data);
        setAvatarBlobUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setAvatarBlobUrl(undefined);
      });

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [avatarUrl]);

  // Change password & email verification state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [emailVerified, setEmailVerified] = useState<boolean>(Boolean(user?.emailVerified));
  const [verifyToken, setVerifyToken] = useState('');
  const [showVerifyInput, setShowVerifyInput] = useState(false);
  const [verifyingEmail, setVerifyingEmail] = useState(false);

  const { register, handleSubmit, reset } = useForm<ProfileFormValues>({
    defaultValues: {
      displayName: user?.name || '',
      unitPreference: user?.preferences?.unitSystem === 'imperial' ? 'IMPERIAL' : 'METRIC',
      heightCm: '',
      dateOfBirth: '',
      gender: '',
      activityLevel: '',
      fitnessGoal: '',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    },
  });

  useEffect(() => {
    const fetchProfile = async () => {
      setLoadingProfile(true);
      try {
        const [{ data }, meRes] = await Promise.all([
          profileApi.getProfile(),
          authApi.getMe().catch(() => null),
        ]);
        if (meRes?.data) {
          setEmailVerified(Boolean(meRes.data.emailVerified));
        }
        reset({
          displayName: data.displayName || user?.name || '',
          unitPreference: data.unitPreference === 'IMPERIAL' ? 'IMPERIAL' : 'METRIC',
          heightCm: data.heightCm != null ? String(data.heightCm) : '',
          dateOfBirth: data.dateOfBirth || '',
          gender: data.gender || '',
          activityLevel: data.activityLevel || '',
          fitnessGoal: data.fitnessGoal || '',
          timezone: data.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        });
        if (data.avatarUrl) {
          setAvatarUrl(data.avatarUrl);
        }
      } catch (err) {
        console.error('Failed to load profile', err);
        toast.error('Could not load your profile details.', 'Load Error');
      } finally {
        setLoadingProfile(false);
      }
    };
    fetchProfile();
  }, [reset]);

  const onSubmit = async (formData: ProfileFormValues) => {
    setSavingProfile(true);
    try {
      const payload: Record<string, any> = {
        displayName: formData.displayName?.trim() || undefined,
        unitPreference: formData.unitPreference,
        timezone: formData.timezone?.trim() || 'UTC',
      };
      if (formData.heightCm) payload.heightCm = Number(formData.heightCm);
      if (formData.dateOfBirth) payload.dateOfBirth = formData.dateOfBirth;
      if (formData.gender) payload.gender = formData.gender;
      if (formData.activityLevel) payload.activityLevel = formData.activityLevel;
      if (formData.fitnessGoal) payload.fitnessGoal = formData.fitnessGoal;

      const { data: updatedProfile } = await profileApi.updateProfile(payload);
      if (user) {
        const token = useAuthStore.getState().token;
        if (token) {
          setAuth(token, {
            ...user,
            name: updatedProfile.displayName || user.name,
            avatarUrl: updatedProfile.avatarUrl || user.avatarUrl,
            preferences: {
              unitSystem: updatedProfile.unitPreference === 'IMPERIAL' ? 'imperial' : 'metric',
            },
          });
        }
      }
      toast.success('Your profile settings have been updated.', 'Profile Saved');
    } catch (err: any) {
      console.error(err);
      const msg = err?.response?.data?.message || 'Failed to update profile. Please check your entries.';
      toast.error(msg, 'Update Failed');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('Please choose an image file (JPG, PNG, WEBP).', 'Invalid File');
      return;
    }

    setUploadingAvatar(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const { data: updatedProfile } = await profileApi.uploadAvatar(formData);
      setAvatarUrl(updatedProfile.avatarUrl);
      if (user) {
        const token = useAuthStore.getState().token;
        if (token) {
          setAuth(token, { ...user, avatarUrl: updatedProfile.avatarUrl });
        }
      }
      toast.success('Avatar updated.', 'Uploaded');
    } catch (err: any) {
      console.error('Avatar upload failed', err);
      toast.error(err?.response?.data?.message || 'Failed to upload avatar.', 'Upload Failed');
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters.', 'Validation Error');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match.', 'Validation Error');
      return;
    }

    setChangingPassword(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password updated. All existing sessions were signed out; please sign in again.', 'Password Updated');
      useAuthStore.getState().logout();
    } catch (err: any) {
      console.error('Failed to change password', err);
      toast.error(err?.response?.data?.message || 'Could not change password.', 'Error');
    } finally {
      setChangingPassword(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto p-6 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-surface-900 dark:text-surface-100">Profile Settings</h1>
        <p className="text-xs text-surface-500 dark:text-surface-400 mt-1">
          Manage your metrics, training goals, unit preferences, and account security
        </p>
      </div>

      {/* Profile Details Card */}
      <div className="bg-white dark:bg-surface-900 p-6 rounded-2xl border border-surface-200 dark:border-surface-800 shadow-md space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-surface-200 dark:border-surface-800 pb-5">
          <div className="flex items-center gap-4">
            <div className="h-14 w-14 rounded-full bg-brand-500/15 border border-brand-500/30 flex items-center justify-center text-lg font-bold text-brand-600 dark:text-brand-400 overflow-hidden">
              {avatarBlobUrl ? (
                <img src={avatarBlobUrl} alt="Avatar" className="h-full w-full object-cover" />
              ) : (
                user?.name?.[0]?.toUpperCase() || 'U'
              )}
            </div>
            <div>
              <p className="font-semibold text-surface-900 dark:text-surface-100">{user?.name || 'User'}</p>
              <div className="flex flex-wrap items-center gap-2 mt-0.5">
                <p className="text-xs text-surface-500 dark:text-surface-400">{user?.email}</p>
                {emailVerified ? (
                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold border border-emerald-500/30">
                    Verified
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await authApi.requestEmailVerification();
                        setShowVerifyInput(true);
                        toast.info('Verification token issued. Enter the token below to verify.', 'Verification Requested');
                      } catch {
                        toast.error('Failed to request email verification.', 'Error');
                      }
                    }}
                    className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 text-[10px] font-semibold border border-amber-500/30 hover:bg-amber-500/25 cursor-pointer"
                  >
                    Unverified · Verify Email
                  </button>
                )}
              </div>
              {showVerifyInput && !emailVerified && (
                <div className="mt-2 flex items-center gap-2">
                  <input
                    type="text"
                    value={verifyToken}
                    onChange={(e) => setVerifyToken(e.target.value)}
                    placeholder="Paste verification token"
                    className="px-2.5 py-1 text-xs rounded-lg border border-surface-300 dark:border-surface-700 bg-surface-50 dark:bg-surface-950 text-surface-900 dark:text-surface-100 font-mono"
                  />
                  <button
                    type="button"
                    disabled={verifyingEmail || !verifyToken.trim()}
                    onClick={async () => {
                      setVerifyingEmail(true);
                      try {
                        await authApi.confirmEmailVerification(verifyToken.trim());
                        setEmailVerified(true);
                        setShowVerifyInput(false);
                        setVerifyToken('');
                        toast.success('Email address verified!', 'Verified');
                      } catch (err: any) {
                        toast.error(err?.response?.data?.message || 'Invalid verification token.', 'Failed');
                      } finally {
                        setVerifyingEmail(false);
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {verifyingEmail ? 'Verifying...' : 'Confirm'}
                  </button>
                </div>
              )}
            </div>
          </div>

          <label className="px-3.5 py-2 rounded-xl bg-surface-100 dark:bg-surface-800 hover:bg-surface-200 dark:hover:bg-surface-700 text-xs font-semibold text-surface-700 dark:text-surface-200 border border-surface-300 dark:border-surface-700 cursor-pointer transition-colors">
            {uploadingAvatar ? 'Uploading...' : 'Change Avatar'}
            <input type="file" accept="image/*" onChange={handleAvatarChange} className="hidden" disabled={uploadingAvatar} />
          </label>
        </div>

        {loadingProfile ? (
          <div className="py-8 text-center text-xs text-surface-500">Loading profile...</div>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Display Name
                </label>
                <input
                  type="text"
                  {...register('displayName')}
                  className="input-field"
                  placeholder="Jordan Lee"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Unit Preference
                </label>
                <select {...register('unitPreference')} className="input-field">
                  <option value="METRIC">Metric (kg, cm)</option>
                  <option value="IMPERIAL">Imperial (lbs, in)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Height (cm)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="50"
                  max="300"
                  {...register('heightCm')}
                  className="input-field font-mono"
                  placeholder="e.g. 175"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Date of Birth
                </label>
                <input type="date" {...register('dateOfBirth')} className="input-field" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Gender
                </label>
                <select {...register('gender')} className="input-field">
                  <option value="">Prefer not to specify</option>
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                  <option value="PREFER_NOT_TO_SAY">Prefer not to say</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Activity Level
                </label>
                <select {...register('activityLevel')} className="input-field">
                  <option value="">Select activity level</option>
                  <option value="SEDENTARY">Sedentary</option>
                  <option value="LIGHT">Light</option>
                  <option value="MODERATE">Moderate</option>
                  <option value="ACTIVE">Active</option>
                  <option value="VERY_ACTIVE">Very Active</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Fitness Goal
                </label>
                <select {...register('fitnessGoal')} className="input-field">
                  <option value="">Select fitness goal</option>
                  <option value="LOSE_FAT">Lose Fat</option>
                  <option value="MAINTAIN">Maintain</option>
                  <option value="BUILD_MUSCLE">Build Muscle</option>
                  <option value="RECOMP">Body Recomposition</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                  Timezone
                </label>
                <input type="text" {...register('timezone')} className="input-field" placeholder="UTC" />
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={savingProfile}
                className="btn-primary cursor-pointer"
              >
                {savingProfile ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Security / Change Password Card */}
      <div className="bg-white dark:bg-surface-900 p-6 rounded-2xl border border-surface-200 dark:border-surface-800 shadow-md space-y-4">
        <h2 className="text-lg font-bold text-surface-900 dark:text-surface-100">Change Password</h2>
        <form onSubmit={handleChangePassword} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                Current Password
              </label>
              <PasswordInput
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="input-field"
                revealDurationSeconds={7}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                New Password
              </label>
              <PasswordInput
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="input-field"
                revealDurationSeconds={7}
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-surface-600 dark:text-surface-300 uppercase tracking-wider mb-1.5">
                Confirm New Password
              </label>
              <PasswordInput
                required
                minLength={8}
                maxLength={72}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="input-field"
                revealDurationSeconds={7}
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button type="submit" disabled={changingPassword} className="btn-secondary cursor-pointer">
              {changingPassword ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProfilePage;
