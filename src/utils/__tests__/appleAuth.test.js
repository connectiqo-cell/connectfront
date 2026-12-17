/**
 * Apple sign-in. The cases that matter are the ones Apple's API makes easy to
 * get wrong: a cancelled sheet is not an error, and the user's name arrives
 * exactly once and must be captured on that first pass.
 */
const mockPerformRequest = jest.fn();
const mockSignInWithIdToken = jest.fn();
const mockUpdateUser = jest.fn();
const mockInvoke = jest.fn();

jest.mock('@invertase/react-native-apple-authentication', () => ({
  __esModule: true,
  default: {
    isSupported: true,
    performRequest: (...args) => mockPerformRequest(...args),
  },
  AppleAuthRequestOperation: { LOGIN: 1 },
  AppleAuthRequestScope: { EMAIL: 0, FULL_NAME: 1 },
  AppleAuthError: { CANCELED: '1001' },
}));

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      signInWithIdToken: (...args) => mockSignInWithIdToken(...args),
      updateUser: (...args) => mockUpdateUser(...args),
    },
    functions: { invoke: (...args) => mockInvoke(...args) },
  },
}));

jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

const {
  signInWithApple,
  appleDisplayName,
  revokeAppleAccess,
  APPLE_SIGN_IN_AVAILABLE,
} = require('../appleAuth');

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdateUser.mockResolvedValue({ data: {}, error: null });
});

describe('signInWithApple', () => {
  it('exchanges the identity token for a Supabase session', async () => {
    mockPerformRequest.mockResolvedValue({ identityToken: 'tok', fullName: null });
    mockSignInWithIdToken.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });

    const result = await signInWithApple();

    expect(mockSignInWithIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'tok' });
    expect(result).toEqual({ user: { id: 'u1' }, cancelled: false });
  });

  it('asks for email and full name', async () => {
    mockPerformRequest.mockResolvedValue({ identityToken: 'tok' });
    mockSignInWithIdToken.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });

    await signInWithApple();

    expect(mockPerformRequest).toHaveBeenCalledWith(
      expect.objectContaining({ requestedScopes: [0, 1] }),
    );
  });

  // Apple hands the name over once and never again. If it is not saved here
  // it is gone for good.
  it('saves the name on the first authorization', async () => {
    mockPerformRequest.mockResolvedValue({
      identityToken: 'tok',
      fullName: { givenName: 'Nishadh', familyName: 'Nikam' },
    });
    mockSignInWithIdToken.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });

    await signInWithApple();

    expect(mockUpdateUser).toHaveBeenCalledWith({ data: { full_name: 'Nishadh Nikam' } });
  });

  it('does not write an empty name on later sign-ins', async () => {
    mockPerformRequest.mockResolvedValue({ identityToken: 'tok', fullName: null });
    mockSignInWithIdToken.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });

    await signInWithApple();

    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('still signs in when saving the name fails', async () => {
    mockPerformRequest.mockResolvedValue({
      identityToken: 'tok',
      fullName: { givenName: 'A', familyName: 'B' },
    });
    mockSignInWithIdToken.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
    mockUpdateUser.mockRejectedValue(new Error('offline'));

    await expect(signInWithApple()).resolves.toEqual({ user: { id: 'u1' }, cancelled: false });
  });

  it('reports a dismissed sheet as cancelled, not an error', async () => {
    mockPerformRequest.mockRejectedValue({ code: '1001' });

    await expect(signInWithApple()).resolves.toEqual({ cancelled: true });
    expect(mockSignInWithIdToken).not.toHaveBeenCalled();
  });

  it('rethrows a real failure', async () => {
    mockPerformRequest.mockRejectedValue(new Error('boom'));
    await expect(signInWithApple()).rejects.toThrow('boom');
  });

  it('throws when Apple returns no identity token', async () => {
    mockPerformRequest.mockResolvedValue({ identityToken: null });
    await expect(signInWithApple()).rejects.toThrow(/identity token/i);
  });

  it('surfaces a Supabase rejection', async () => {
    mockPerformRequest.mockResolvedValue({ identityToken: 'tok' });
    mockSignInWithIdToken.mockResolvedValue({ data: null, error: new Error('bad audience') });
    await expect(signInWithApple()).rejects.toThrow('bad audience');
  });
});

describe('appleDisplayName', () => {
  it('prefers the stored full name', () => {
    expect(appleDisplayName({ user_metadata: { full_name: 'Nishadh Nikam' } }))
      .toBe('Nishadh Nikam');
  });

  it('falls back to the email local part', () => {
    expect(appleDisplayName({ email: 'nishadh@example.com' })).toBe('nishadh');
  });

  // "Hide My Email" gives an opaque relay address; prefilling that random
  // string as someone's name is worse than leaving the field empty.
  it('refuses to prefill a private-relay address', () => {
    expect(appleDisplayName({ email: 'x7k2m9@privaterelay.appleid.com' })).toBe('');
  });

  it('is empty for an unknown user', () => {
    expect(appleDisplayName(null)).toBe('');
  });
});

describe('APPLE_SIGN_IN_AVAILABLE', () => {
  it('is on for a supported iOS device', () => {
    expect(APPLE_SIGN_IN_AVAILABLE).toBe(true);
  });
});

/**
 * Guideline 5.1.1(v). The rule that matters more than success: a failure here
 * must never stop an account deletion — Apple requires the deletion to be
 * honoured even when no token can be obtained.
 */
describe('revokeAppleAccess', () => {
  it('sends a fresh authorization code to the edge function', async () => {
    mockPerformRequest.mockResolvedValue({ authorizationCode: 'code-123' });
    mockInvoke.mockResolvedValue({ data: { revoked: true }, error: null });

    await expect(revokeAppleAccess()).resolves.toBe(true);
    expect(mockInvoke).toHaveBeenCalledWith('apple-revoke', {
      body: { authorizationCode: 'code-123' },
    });
  });

  it('asks for no scopes — this is a revocation, not a sign-in', async () => {
    mockPerformRequest.mockResolvedValue({ authorizationCode: 'c' });
    mockInvoke.mockResolvedValue({ data: { revoked: true }, error: null });

    await revokeAppleAccess();

    expect(mockPerformRequest).toHaveBeenCalledWith(
      expect.objectContaining({ requestedScopes: [] }),
    );
  });

  it('returns false, never throws, when the user dismisses the sheet', async () => {
    mockPerformRequest.mockRejectedValue({ code: '1001' });
    await expect(revokeAppleAccess()).resolves.toBe(false);
  });

  it('returns false, never throws, when the edge function fails', async () => {
    mockPerformRequest.mockResolvedValue({ authorizationCode: 'c' });
    mockInvoke.mockResolvedValue({ data: null, error: new Error('502') });
    await expect(revokeAppleAccess()).resolves.toBe(false);
  });

  it('returns false when Apple gives no authorization code', async () => {
    mockPerformRequest.mockResolvedValue({ authorizationCode: null });
    await expect(revokeAppleAccess()).resolves.toBe(false);
    expect(mockInvoke).not.toHaveBeenCalled();
  });

  it('returns false when the function reports it did not revoke', async () => {
    mockPerformRequest.mockResolvedValue({ authorizationCode: 'c' });
    mockInvoke.mockResolvedValue({ data: { revoked: false }, error: null });
    await expect(revokeAppleAccess()).resolves.toBe(false);
  });
});
