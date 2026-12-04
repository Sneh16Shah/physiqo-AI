import React, { useState, useRef, useEffect } from 'react';
import { aiApi } from '../../../api/ai.api';
import { toast } from '../../../stores/toastStore';

interface MealPhotoEstimateProps {
  isOpen: boolean;
  onClose: () => void;
  onAddToLog: (estimatedData: any, mealType: string) => void;
  defaultMealType?: string;
}

const MAX_IMAGE_SIZE = 15 * 1024 * 1024;

export const MealPhotoEstimate: React.FC<MealPhotoEstimateProps> = ({
  isOpen,
  onClose,
  onAddToLog,
  defaultMealType = 'BREAKFAST',
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [estimate, setEstimate] = useState<any>(null);
  const [mealType, setMealType] = useState(defaultMealType);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMealType(defaultMealType);
  }, [defaultMealType, isOpen]);

  useEffect(() => {
    return () => {
      if (preview) {
        URL.revokeObjectURL(preview);
      }
    };
  }, [preview]);

  if (!isOpen) return null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (!selectedFile) return;

    if (!selectedFile.type.startsWith('image/')) {
      toast.error('Please upload a valid image file (JPG, PNG, or WEBP).', 'Invalid File');
      return;
    }
    if (selectedFile.size > MAX_IMAGE_SIZE) {
      toast.error('Meal photo must be smaller than 15 MB.', 'File Too Large');
      return;
    }

    if (preview) {
      URL.revokeObjectURL(preview);
    }
    setFile(selectedFile);
    setPreview(URL.createObjectURL(selectedFile));
    setEstimate(null);
  };

  const handleAnalyze = async () => {
    if (!file) return;
    setLoading(true);
    try {
      const response = await aiApi.estimateMealPhoto(file);
      const payload = response?.data ?? response;
      if (!payload || !Array.isArray(payload.items)) {
        toast.error('AI service could not detect food items in this photo.', 'Analysis Error');
        return;
      }
      setEstimate(payload);
    } catch (err: any) {
      const msg = err?.response?.data?.message || 'Failed to analyze meal photo. Please try again.';
      toast.error(msg, 'Analysis Error');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    if (preview) {
      URL.revokeObjectURL(preview);
    }
    setFile(null);
    setPreview(null);
    setEstimate(null);
  };

  const handleAdd = () => {
    if (estimate) {
      onAddToLog(estimate, mealType);
      handleReset();
      onClose();
    }
  };

  const totalCalories = Math.round(Number(estimate?.total_calories ?? estimate?.totalCalories ?? 0));
  const totalProtein = Math.round(Number(estimate?.total_protein_g ?? estimate?.macros?.protein ?? 0));
  const totalCarbs = Math.round(Number(estimate?.total_carbs_g ?? estimate?.macros?.carbs ?? 0));
  const totalFat = Math.round(Number(estimate?.total_fat_g ?? estimate?.macros?.fat ?? 0));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-surface-200 bg-white p-6 shadow-2xl dark:border-surface-800 dark:bg-surface-900">
        <div className="mb-6 flex items-center justify-between">
          <h2 className="flex items-center text-xl font-bold text-surface-900 dark:text-surface-100">
            <svg className="mr-2 h-5 w-5 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"
              />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 13a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            AI Meal Estimation
          </h2>
          <button
            type="button"
            onClick={() => {
              handleReset();
              onClose();
            }}
            className="text-surface-500 hover:text-surface-900 dark:text-surface-400 dark:hover:text-surface-100 cursor-pointer"
          >
            <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        {!estimate ? (
          <div className="space-y-4">
            {!preview ? (
              <div
                className="cursor-pointer rounded-xl border-2 border-dashed border-surface-300 bg-surface-50 p-8 text-center transition-colors hover:border-brand-500 dark:border-surface-700 dark:bg-surface-950"
                onClick={() => fileInputRef.current?.click()}
              >
                <svg
                  className="mx-auto mb-3 h-12 w-12 text-surface-500 dark:text-surface-400"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
                  />
                </svg>
                <p className="font-medium text-surface-700 dark:text-surface-300">Click to upload meal photo</p>
                <p className="mt-1 text-sm text-surface-500 dark:text-surface-400">JPG, PNG, WEBP up to 15 MB</p>
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-surface-50 dark:bg-surface-950">
                  <img src={preview} alt="Meal preview" className="max-h-full max-w-full object-contain" />
                </div>
                <div className="flex space-x-3">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="flex-1 rounded-lg bg-surface-100 px-4 py-2 text-sm font-medium text-surface-900 transition-colors hover:bg-surface-200 dark:bg-surface-800 dark:text-surface-100 dark:hover:bg-surface-700 cursor-pointer"
                  >
                    Choose Another
                  </button>
                  <button
                    type="button"
                    onClick={handleAnalyze}
                    disabled={loading}
                    className="flex flex-1 items-center justify-center rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-500 disabled:opacity-50 cursor-pointer"
                  >
                    {loading ? 'Analyzing...' : 'Analyze Photo'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            <div className="rounded-r border-l-4 border-yellow-500 bg-yellow-50 p-3.5 dark:bg-yellow-900/30">
              <p className="text-sm text-yellow-800 dark:text-yellow-200">
                <strong>Disclaimer:</strong> AI estimates are approximate. Verify portions before logging.
              </p>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Log Under Meal
              </label>
              <select
                value={mealType}
                onChange={(e) => setMealType(e.target.value)}
                className="w-full rounded-lg border border-surface-200 bg-surface-50 px-3 py-2 text-sm font-medium text-surface-900 focus:border-brand-500 focus:outline-none dark:border-surface-800 dark:bg-surface-950 dark:text-surface-100"
              >
                <option value="BREAKFAST">Breakfast</option>
                <option value="LUNCH">Lunch</option>
                <option value="DINNER">Dinner</option>
                <option value="SNACK">Snacks</option>
              </select>
            </div>

            <div>
              <h3 className="mb-3 border-b border-surface-200 pb-2 text-base font-semibold text-surface-900 dark:border-surface-800 dark:text-surface-100">
                Estimated Items
              </h3>
              <ul className="space-y-2">
                {estimate.items?.map((item: any, idx: number) => (
                  <li key={idx} className="flex justify-between text-sm">
                    <span className="capitalize text-surface-700 dark:text-surface-300">
                      {item.name}{' '}
                      <span className="text-surface-500 dark:text-surface-400">
                        ({item.portion_size || item.portion || '1 serving'})
                      </span>
                    </span>
                    <span className="font-medium text-surface-900 dark:text-surface-100">
                      {Math.round(Number(item.calories || 0))} kcal
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-lg border border-surface-200 bg-surface-50 p-4 dark:border-surface-800 dark:bg-surface-950">
              <h3 className="mb-2 text-xs font-medium uppercase tracking-wider text-surface-500 dark:text-surface-400">
                Total Macros
              </h3>
              <div className="grid grid-cols-4 gap-4 text-center">
                <div>
                  <div className="mb-1 text-xs text-surface-500 dark:text-surface-400">Calories</div>
                  <div className="font-bold text-surface-900 dark:text-surface-100">{totalCalories}</div>
                </div>
                <div>
                  <div className="mb-1 text-xs text-surface-500 dark:text-surface-400">Protein</div>
                  <div className="font-bold text-blue-600 dark:text-blue-400">{totalProtein}g</div>
                </div>
                <div>
                  <div className="mb-1 text-xs text-surface-500 dark:text-surface-400">Carbs</div>
                  <div className="font-bold text-green-600 dark:text-green-400">{totalCarbs}g</div>
                </div>
                <div>
                  <div className="mb-1 text-xs text-surface-500 dark:text-surface-400">Fat</div>
                  <div className="font-bold text-yellow-600 dark:text-yellow-400">{totalFat}g</div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex space-x-3">
              <button
                type="button"
                onClick={handleReset}
                className="flex-1 rounded-lg bg-surface-100 px-4 py-2 text-sm font-medium text-surface-900 transition-colors hover:bg-surface-200 dark:bg-surface-800 dark:text-surface-100 dark:hover:bg-surface-700 cursor-pointer"
              >
                Retake
              </button>
              <button
                type="button"
                onClick={handleAdd}
                className="flex-1 rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-500 cursor-pointer"
              >
                Add to Meal Log
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
