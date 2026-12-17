import { Platform } from 'react-native';
import appleAuth, {
  AppleAuthRequestOperation,
  AppleAuthRequestScope,
  AppleAuthError,
} from '@invertase/react-native-apple-authentication';
import { supabase } from '../lib/supabase';

/**
 * Sign in with Apple, native (Authentication Services), not the web OAuth flow.
 *
 * Supabase setup is only two fields, because native needs no Services ID and
 * no .p8 signing key: Authentication > Providers > Apple, enabled, with the
 * app's bundle id `com.connectiqo.app` in Client IDs. Native tokens are
 * accepted when their audience appears anywhere in that list. The Secret Key
 * field stays EMPTY — it belongs to the web flow, which also carries Apple's
 * 6-month key rotation. We avoid both by staying native.
 *
 * Xcode needs the "Sign in with Apple" capability on the target, and the App
 * ID needs the same capability enabled in the Apple Developer portal.
 *
 * Apple requires this button whenever a third-party login (our Google button)
 * sets up the primary account — App Store Review Guideline 4.8.
 */

/** iOS only, and only where the OS is new enough to have the API at all. */
export const APPLE_SIGN_IN_AVAILABLE =
  Platform.OS === 'ios' && Boolean(appleAuth?.isSupported);

/**
 * Apple returns the user's name ONLY on the very first authorization for this
 * app, and never again — not on any later sign-in, and not after the app is
 * deleted and reinstalled. So it is folded into user_metadata immediately,
 * where CompleteProfileScreen reads it like Google's.
 */
async function persistFirstRunName(fullName) {
  const name = [fullName?.givenName, fullName?.familyName]
    .filter(Boolean)
    .join(' ')
    .trim();
  if (!name) return;
  try {
    await supabase.auth.updateUser({ data: { full_name: name } });
  } catch {
    // Best effort. The finish-profile screen still asks, so a failure here
    // costs the user one typed field, not the sign-in.
  }
}

/**
 * Shows the native Apple sheet and leaves a Supabase session behind.
 * AuthContext's onAuthStateChange listener takes it from there.
 *
 * @returns {Promise<{user: object, cancelled: false}|{cancelled: true}>}
 *   cancelled when the user dismisses the sheet — callers stop their spinner
 *   and say nothing, because that is not a failure.
 */
export async function signInWithApple() {
  if (!APPLE_SIGN_IN_AVAILABLE) {
    throw new Error('Sign in with Apple is not available on this device.');
  }

  let response;
  try {
    response = await appleAuth.performRequest({
      requestedOperation: AppleAuthRequestOperation.LOGIN,
      // Email is required: the whole account model keys on it, which is also
      // why "Allow users without an email" stays off in Supabase.
      requestedScopes: [AppleAuthRequestScope.EMAIL, AppleAuthRequestScope.FULL_NAME],
    });
  } catch (error) {
    if (error?.code === AppleAuthError.CANCELED) return { cancelled: true };
    throw error;
  }

  const idToken = response?.identityToken;
  if (!idToken) throw new Error('Apple sign-in did not return an identity token.');

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: idToken,
  });
  if (error) throw error;
  if (!data?.user) throw new Error('Apple sign-in did not return an account.');

  // Only ever non-null on the first authorization; see persistFirstRunName.
  await persistFirstRunName(response?.fullName);

  return { user: data.user, cancelled: false };
}

/**
 * Name Apple gave us, for prefilling the finish-profile form.
 *
 * Falls back to the email's local part, which for a user who chose "Hide My
 * Email" is an opaque relay string — so the field is prefilled with something
 * they will want to correct, rather than left blank.
 */
export function appleDisplayName(user) {
  const meta = user?.user_metadata || {};
  const name = meta.full_name || meta.name || '';
  if (name.trim()) return name.trim();
  const email = user?.email || '';
  if (!email.includes('@')) return '';
  // A private-relay local part is random noise; better to ask than to prefill it.
  if (email.endsWith('@privaterelay.appleid.com')) return '';
  return email.split('@')[0];
}

/**
 * Revokes the user's Sign in with Apple grant, for account deletion.
 *
 * Guideline 5.1.1(v) is not satisfied by deleting our own rows: Apple's grant
 * has to be revoked too (TN3194). Revocation needs an authorization code, and
 * those expire in minutes, so rather than storing one we ask Apple for a fresh
 * one at deletion time — nothing Apple issues is ever persisted.
 *
 * Best effort by design. Apple is explicit that a deletion request must be
 * honoured even when no token is available, so every failure here resolves
 * false and the caller deletes anyway. Never let this block a deletion.
 *
 * @returns {Promise<boolean>} true only when Apple confirmed the revocation
 */
export async function revokeAppleAccess() {
  if (!APPLE_SIGN_IN_AVAILABLE) return false;
  try {
    const response = await appleAuth.performRequest({
      requestedOperation: AppleAuthRequestOperation.LOGIN,
      requestedScopes: [],
    });
    const authorizationCode = response?.authorizationCode;
    if (!authorizationCode) return false;

    const { data, error } = await supabase.functions.invoke('apple-revoke', {
      body: { authorizationCode },
    });
    if (error) throw error;
    return Boolean(data?.revoked);
  } catch (error) {
    // Includes the user dismissing the sheet. Deletion still proceeds.
    console.warn('Apple revoke skipped:', error?.message || error);
    return false;
  }
}
