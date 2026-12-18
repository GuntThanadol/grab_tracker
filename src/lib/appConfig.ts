export type AppMode = 'personal' | 'public';

export const APP_MODE: AppMode =
  (process.env.NEXT_PUBLIC_APP_MODE || '').trim().toLowerCase() === 'public'
    ? 'public'
    : 'personal';

export const IS_PUBLIC_MULTI_USER: boolean = APP_MODE === 'public';

export const IS_LINE_ENABLED: boolean =
  !IS_PUBLIC_MULTI_USER &&
  (process.env.NEXT_PUBLIC_ENABLE_LINE || 'true').trim().toLowerCase() !== 'false';

export const DEFAULT_FUEL_RATE_KM_PER_L: number = IS_PUBLIC_MULTI_USER ? 50 : 71.4;

export function isLineFeatureEnabledServer(): boolean {
  const mode = (process.env.NEXT_PUBLIC_APP_MODE || '').trim().toLowerCase();
  if (mode === 'public') return false;
  const flag = (process.env.NEXT_PUBLIC_ENABLE_LINE || 'true').trim().toLowerCase();
  return flag !== 'false';
}
