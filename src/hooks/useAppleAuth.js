import { useCallback, useState } from 'react';
import { authApi } from '../api/authApi';

/**
 * Drives the "Continue with Apple" button on Login and Signup — one button
 * serves both, since Apple sign-in and sign-up are the same flow.
 *
 * On success there is nothing to navigate: AuthContext's onAuthStateChange
 * picks up the session and RootNavigator swaps the stack, sending brand-new
 * accounts to CompleteProfile and returning users straight into the app.
 *
 * @param reportError how the host screen shows a message (error banner, toast)
 */
export function useAppleAuth(reportError) {
  const [appleBusy, setAppleBusy] = useState(false);

  const startAppleAuth = useCallback(async () => {
    setAppleBusy(true);
    try {
      const { cancelled } = await authApi.signInWithApple();
      // Dismissed the sheet — not a failure, so say nothing.
      if (cancelled) return;
    } catch (error) {
      console.warn('Apple sign-in failed:', error?.message);
      reportError(error?.message || 'Apple sign-in failed. Please try again.');
    } finally {
      setAppleBusy(false);
    }
  }, [reportError]);

  return { appleBusy, startAppleAuth };
}
