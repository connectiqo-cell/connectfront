/**
 * The native sign-in has three outcomes the UI treats differently — a session,
 * a dismissed sheet (silent), and a real failure (message) — plus one setup
 * mistake that is easy to make and hard to debug: configuring the Android
 * client id instead of the Web one, which yields a token Supabase rejects.
 */

// Created inside the factory, not as outer consts: googleAuth.js calls
// GoogleSignin.configure() at import time, which babel hoists above any
// outer `const mockX = jest.fn()` and would read it before initialisation.
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn(),
    signIn: jest.fn(),
    signOut: jest.fn(),
  },
  isErrorWithCode: err => Boolean(err && err.code),
  statusCodes: { SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED' },
}));

jest.mock('../../lib/supabase', () => ({
  supabase: { auth: { signInWithIdToken: jest.fn() } },
}));

import { GoogleSignin } from '@react-native-google-signin/google-signin';
import { supabase } from '../../lib/supabase';

const mockConfigure = GoogleSignin.configure;
const mockHasPlayServices = GoogleSignin.hasPlayServices;
const mockSignIn = GoogleSignin.signIn;
const mockSignOut = GoogleSignin.signOut;
const mockSignInWithIdToken = supabase.auth.signInWithIdToken;

import {
  GOOGLE_WEB_CLIENT_ID,
  googleDisplayName,
  signInWithGoogle,
} from '../googleAuth';

// Captured before any clearAllMocks: configure() runs once, at import.
const configureArgs = mockConfigure.mock.calls[0];

beforeEach(() => {
  jest.clearAllMocks();
  mockHasPlayServices.mockResolvedValue(true);
  mockSignOut.mockResolvedValue(undefined);
  mockSignInWithIdToken.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
});

describe('configuration', () => {
  it('uses the Web client id, not the Android one', () => {
    // The token's audience must match the client Supabase is configured with.
    // An Android client id here produces a token Supabase refuses, with an
    // error that points nowhere near the real cause.
    expect(GOOGLE_WEB_CLIENT_ID).toBe(
      '191149851689-ermj9nk3dre8ird5mpq2cmc0lmidmmp0.apps.googleusercontent.com',
    );
    expect(configureArgs[0]).toEqual(
      expect.objectContaining({ webClientId: GOOGLE_WEB_CLIENT_ID }),
    );
  });
});

describe('signInWithGoogle', () => {
  it('exchanges the ID token for a Supabase session', async () => {
    mockSignIn.mockResolvedValue({ type: 'success', data: { idToken: 'tok-123' } });

    await expect(signInWithGoogle()).resolves.toEqual({
      user: { id: 'u1' },
      cancelled: false,
    });
    expect(mockSignInWithIdToken).toHaveBeenCalledWith({
      provider: 'google',
      token: 'tok-123',
    });
  });

  it('clears the previous account so the picker always shows', async () => {
    // Otherwise a shared device silently reuses whoever signed in last.
    mockSignIn.mockResolvedValue({ type: 'success', data: { idToken: 'tok-123' } });
    await signInWithGoogle();
    expect(mockSignOut).toHaveBeenCalled();
  });

  it('reports a dismissed sheet as cancelled, not as an error', async () => {
    mockSignIn.mockResolvedValue({ type: 'cancelled' });

    await expect(signInWithGoogle()).resolves.toEqual({ cancelled: true });
    expect(mockSignInWithIdToken).not.toHaveBeenCalled();
  });

  it('also handles the older library shape, which threw on cancel', async () => {
    mockSignIn.mockRejectedValue({ code: 'SIGN_IN_CANCELLED' });
    await expect(signInWithGoogle()).resolves.toEqual({ cancelled: true });
  });

  it('propagates a genuine sign-in failure', async () => {
    mockSignIn.mockRejectedValue({ code: 'DEVELOPER_ERROR', message: 'bad config' });
    await expect(signInWithGoogle()).rejects.toMatchObject({ code: 'DEVELOPER_ERROR' });
  });

  it('fails loudly when Supabase rejects the token', async () => {
    mockSignIn.mockResolvedValue({ type: 'success', data: { idToken: 'tok-123' } });
    mockSignInWithIdToken.mockResolvedValue({
      data: null,
      error: new Error('Invalid audience'),
    });
    await expect(signInWithGoogle()).rejects.toThrow('Invalid audience');
  });

  it('checks Play Services before opening the sheet', async () => {
    mockSignIn.mockResolvedValue({ type: 'success', data: { idToken: 'tok-123' } });
    await signInWithGoogle();
    expect(mockHasPlayServices).toHaveBeenCalledWith({ showPlayServicesUpdateDialog: true });
  });
});

describe('googleDisplayName', () => {
  it('prefers the name Google supplied', () => {
    expect(googleDisplayName({ user_metadata: { full_name: ' Nishadh Nikam ' } })).toBe(
      'Nishadh Nikam',
    );
  });

  it('falls back to the email local part so the field is never blank', () => {
    expect(googleDisplayName({ email: 'someone@gmail.com', user_metadata: {} })).toBe('someone');
    expect(googleDisplayName(null)).toBe('');
  });
});

/**
 * iOS has no Play Services: the native SDK needs its own client id and a
 * matching URL scheme, so until both exist the button must not be offered —
 * a control that can only fail is how an App Review rejection starts.
 */
describe('availability gate', () => {
  const load = (os) => {
    let mod;
    jest.isolateModules(() => {
      jest.doMock('react-native', () => ({ Platform: { OS: os } }));
      mod = require('../googleAuth');
    });
    return mod;
  };

  it('is always available on Android', () => {
    expect(load('android').GOOGLE_SIGN_IN_AVAILABLE).toBe(true);
  });

  it('is withheld on iOS while the iOS client id is blank', () => {
    const mod = load('ios');
    expect(mod.GOOGLE_SIGN_IN_AVAILABLE).toBe(Boolean(mod.GOOGLE_IOS_CLIENT_ID));
  });
});

// The iOS SDK returns its result through the reversed client id's URL scheme.
// If the id changes and Info.plist does not, the account sheet opens and never
// comes back — with nothing failing at build time to warn you.
describe('iOS URL scheme matches the iOS client id', () => {
  const fs = require('fs');
  const path = require('path');
  const plist = fs.readFileSync(
    path.join(__dirname, '..', '..', '..', 'ios', 'MyApp', 'Info.plist'),
    'utf8',
  );

  it('registers the reversed client id, and keeps the deep-link scheme', () => {
    const { GOOGLE_IOS_CLIENT_ID } = require('../googleAuth');
    // Nothing to check until the iOS client exists.
    if (!GOOGLE_IOS_CLIENT_ID) return;

    const reversed =
      'com.googleusercontent.apps.' +
      GOOGLE_IOS_CLIENT_ID.replace('.apps.googleusercontent.com', '');

    expect(plist).toContain(`<string>${reversed}</string>`);
    // The app's own deep links must survive alongside it.
    expect(plist).toContain('<string>connectiqo</string>');
  });
});
