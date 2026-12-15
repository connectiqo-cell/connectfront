import { useCallback, useState } from 'react';
import { authApi } from '../api/authApi';

/**
 * Drives the "Continue with Google" button on Login and Signup — the same
 * button serves both, since Google sign-in and sign-up are one flow.
 *
 * On success there is nothing to navigate: AuthContext's onAuthStateChange
 * picks up the session and RootNavigator swaps the stack, sending brand-new
 * accounts to CompleteProfile and returning users straight into the app.
 *
 * @param reportError how the host screen shows a message (error banner, toast)
 */
export function useGoogleAuth(reportError) {
  const [googleBusy, setGoogleBusy] = useState(false);

  const startGoogleAuth = useCallback(async () => {
    setGoogleBusy(true);
    try {
      const { cancelled } = await authApi.signInWithGoogle();
      // Backed out of the browser — not a failure, so say nothing.
      if (cancelled) return;
    } catch (error) {
      console.warn('Google sign-in failed:', error?.message);
      reportError(error?.message || 'Google sign-in failed. Please try again.');
    } finally {
      setGoogleBusy(false);
    }
  }, [reportError]);

  return { googleBusy, startGoogleAuth };
}
