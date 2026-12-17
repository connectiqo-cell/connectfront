/**
 * Google sign-in, native sheet — no browser.
 *
 * Play Services already knows the Google accounts on the device, so it can
 * show the account picker in-app and mint a signed ID token locally. We hand
 * that token to Supabase, which verifies Google's signature on it and returns
 * a normal Supabase session. Nothing leaves the app, so there is no redirect,
 * no custom scheme and no redirect allow-list involved.
 *
 * Auth stays entirely Supabase: no Firebase Auth user is created, auth.users
 * remains the only identity store, and every RLS policy keeps working off
 * auth.uid(). The app's Firebase dependency is for FCM only and is untouched.
 *
 * Setup this depends on:
 *   Google Cloud console (project connectiqo-dff47, 191149851689)
 *     - OAuth client, type Web: the id below. Also what the Supabase
 *       dashboard's Google provider is configured with.
 *     - OAuth client, type Android, for package com.connectiqo.app, one per
 *       signing certificate: upload key, debug key, and — if Play App Signing
 *       is on — Google's re-signing key from Play Console > App integrity.
 *       Play Services refuses to issue a token to an app whose signing
 *       certificate it cannot match, so a missing fingerprint fails only on
 *       the builds signed with that key.
 *     - Google Auth Platform > Audience: the app must be PUBLISHED. While it
 *       is in Testing, only listed test users can sign in; everyone else gets
 *       "Access blocked: app has not completed verification".
 *   Supabase dashboard
 *     - Authentication > Providers > Google: enabled, with the Web client id.
 */
import { Platform } from 'react-native';
import {
  GoogleSignin,
  isErrorWithCode,
  statusCodes,
} from '@react-native-google-signin/google-signin';
import { supabase } from '../lib/supabase';

/**
 * The **Web** client id, not the Android one. Play Services issues the token
 * for the backend that will consume it, so the audience must be the client
 * Supabase is configured with. Passing the Android id here produces a token
 * Supabase rejects. Not a secret: it ships inside every build.
 */
export const GOOGLE_WEB_CLIENT_ID =
  '191149851689-ermj9nk3dre8ird5mpq2cmc0lmidmmp0.apps.googleusercontent.com';

/**
 * The **iOS** client id, from the same Google Cloud project, type iOS, bundle
 * id com.connectiqo.app. Blank until that client exists, because iOS has no
 * Play Services to fall back on: the native SDK is the thing that opens the
 * account sheet, and it needs its own client. Two steps, both required:
 *
 *   1. Put the id here.
 *   2. Register its REVERSED client id ('com.googleusercontent.apps.<id>')
 *      as a URL scheme in ios/MyApp/Info.plist > CFBundleURLTypes — the SDK
 *      hands the result back to the app through that scheme, so without it
 *      the sheet opens and never returns.
 *
 * Not a secret; it ships inside every build. The client_secret.json Google
 * offers for download belongs to a *web* client and has no place in the app.
 */
export const GOOGLE_IOS_CLIENT_ID =
  '191149851689-ni5fs8h728e09fis3o089ihjrom9esok.apps.googleusercontent.com';

/**
 * Whether to offer the button at all. Android is always ready (Play Services
 * mints the token against the web client); iOS only once the two steps above
 * are done. Shipping the button without them gives an iOS user a control that
 * can only ever fail, which is also how an App Review rejection starts.
 */
export const GOOGLE_SIGN_IN_AVAILABLE =
  Platform.OS !== 'ios' || Boolean(GOOGLE_IOS_CLIENT_ID);

GoogleSignin.configure({
  webClientId: GOOGLE_WEB_CLIENT_ID,
  ...(GOOGLE_IOS_CLIENT_ID ? { iosClientId: GOOGLE_IOS_CLIENT_ID } : {}),
  // We only need identity. offlineAccess would ask for a server auth code to
  // call Google APIs on the user's behalf later, which this app never does.
  offlineAccess: false,
});

/**
 * Shows the native account sheet and leaves a Supabase session behind.
 * AuthContext's onAuthStateChange listener takes it from there.
 *
 * @returns {Promise<{user: object, cancelled: false}|{cancelled: true}>}
 *   cancelled when the user dismisses the sheet — callers stop their spinner
 *   and say nothing, because that is not a failure.
 */
export async function signInWithGoogle() {
  // Surfaces the "update Google Play services" dialog instead of failing with
  // an opaque error on a device with an outdated or missing Play Services.
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });

  // Without this the picker is skipped on a device that signed in before, so
  // a shared phone would silently reuse whoever used the app last.
  try {
    await GoogleSignin.signOut();
  } catch {
    // Nothing was signed in — nothing to clear.
  }

  let response;
  try {
    response = await GoogleSignin.signIn();
  } catch (error) {
    // Older versions of the library threw for a dismissed sheet rather than
    // returning a cancelled result; both shapes are treated the same.
    if (isErrorWithCode(error) && error.code === statusCodes.SIGN_IN_CANCELLED) {
      return { cancelled: true };
    }
    throw error;
  }

  if (response?.type === 'cancelled') return { cancelled: true };

  // v13+ nests the account under `data`; older versions returned it flat.
  const idToken = response?.data?.idToken ?? response?.idToken;
  if (!idToken) throw new Error('Google sign-in did not return an ID token.');

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'google',
    token: idToken,
  });
  if (error) throw error;
  if (!data?.user) throw new Error('Google sign-in did not return an account.');

  return { user: data.user, cancelled: false };
}

/** Name Google gave us, for prefilling the finish-profile form. */
export function googleDisplayName(user) {
  const meta = user?.user_metadata || {};
  const name = meta.full_name || meta.name || '';
  if (name.trim()) return name.trim();
  const email = user?.email || '';
  return email.includes('@') ? email.split('@')[0] : '';
}
