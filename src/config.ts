/**
 * Public settings that ship inside the app. Everything here is meant to be public (it is visible
 * in any APK anyway): addresses and client ids, never secrets. Secret keys (Supabase service key,
 * Gemini, RevenueCat secret) live only in the Supabase function's secrets.
 */
export const PUBLIC_CONFIG = {
  /** FokDay API (Supabase Edge Function). */
  apiUrl: 'https://eqvyjnhkhyqzwurdtumh.supabase.co/functions/v1/momentum',
  supabaseUrl: 'https://eqvyjnhkhyqzwurdtumh.supabase.co',
  /** Supabase publishable key: public by design; every table is closed to it (RLS without policies). */
  supabasePublishableKey: 'sb_publishable_SwzPD8gg9vVtjNowByM_fw_x9DQ1KtF',
  /** Google OAuth "Web" client id (from Google Cloud); empty until Google sign-in is set up. */
  googleWebClientId: '852230461173-lnh7afh6no2ej0pbdrfrq1qbbli1c0cp.apps.googleusercontent.com',
  /** RevenueCat public Android SDK key (starts with goog_), from EXPO_PUBLIC_REVENUECAT_ANDROID_KEY; empty turns purchases off. */
  revenueCatAndroidKey: process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? '',
  /** AdMob rewarded ad unit (ca-app-pub-…/…), from EXPO_PUBLIC_ADMOB_REWARDED_ANDROID; empty uses Google's test unit. */
  admobRewardedUnitAndroid: process.env.EXPO_PUBLIC_ADMOB_REWARDED_ANDROID ?? '',
} as const;
