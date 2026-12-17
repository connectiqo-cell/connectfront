/**
 * Covers the three failure modes the web rollout hit:
 *   - a duplicate email/password signup looking like success (OTP screen trap),
 *   - a profile write that cannot be retried after a partial failure,
 *   - an email that already belongs to a different auth user.
 */
const mockSignUp = jest.fn();
const mockRpc = jest.fn();
const mockUpdateUser = jest.fn();
const mockUpsert = jest.fn();
const mockEq = jest.fn();
const mockUpdate = jest.fn(() => ({ eq: mockEq }));
const mockFrom = jest.fn(() => ({ upsert: mockUpsert, update: mockUpdate }));

jest.mock('../../lib/supabase', () => ({
  supabase: {
    auth: {
      signUp: (...args) => mockSignUp(...args),
      updateUser: (...args) => mockUpdateUser(...args),
    },
    from: (...args) => mockFrom(...args),
    rpc: (...args) => mockRpc(...args),
  },
}));
jest.mock('../../utils/googleAuth', () => ({ signInWithGoogle: jest.fn() }));
jest.mock('../../utils/appleAuth', () => ({ signInWithApple: jest.fn() }));

import { authApi } from '../authApi';

beforeEach(() => {
  jest.clearAllMocks();
  mockUpsert.mockResolvedValue({ error: null });
  mockEq.mockResolvedValue({ error: null });
  mockUpdateUser.mockResolvedValue({ error: null });
});

describe('signUp duplicate-email guard', () => {
  it('rejects an email that is already registered', async () => {
    // What Supabase actually returns for a duplicate signup when email
    // confirmation is on: a user with no identities, and no error.
    mockSignUp.mockResolvedValue({
      data: { user: { id: 'obfuscated', identities: [] }, session: null },
      error: null,
    });

    await expect(
      authApi.signUp({ email: 'taken@gmail.com', password: 'Passw0rd1', name: 'A', role: 'both' }),
    ).rejects.toThrow(/already exists/i);
  });

  it('still reports a genuinely new signup as needing verification', async () => {
    mockSignUp.mockResolvedValue({
      data: { user: { id: 'u1', identities: [{ provider: 'email' }] }, session: null },
      error: null,
    });

    const result = await authApi.signUp({
      email: 'new@gmail.com',
      password: 'Passw0rd1',
      name: 'A',
      role: 'both',
    });
    expect(result.needsVerification).toBe(true);
  });
});

describe('emailTakenByOtherAccount', () => {
  it('asks the RPC, because RLS hides other users rows', async () => {
    mockRpc.mockResolvedValue({ data: true, error: null });
    await expect(authApi.emailTakenByOtherAccount()).resolves.toBe(true);
    expect(mockRpc).toHaveBeenCalledWith('email_taken_by_other_account');
  });

  it('fails open, so a network blip does not lock out a new account', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'network' } });
    await expect(authApi.emailTakenByOtherAccount()).resolves.toBe(false);
  });
});

describe('completeGoogleProfile', () => {
  it('is retry-safe and never regenerates the username', async () => {
    await authApi.completeGoogleProfile({
      userId: 'u1',
      email: 'new@gmail.com',
      name: 'Nishadh',
      phone: '9876543210',
    });

    // Insert must not clobber an existing row...
    const [row, options] = mockUpsert.mock.calls[0];
    expect(options).toEqual({ onConflict: 'id', ignoreDuplicates: true });
    expect(row).toMatchObject({ id: 'u1', role: 'both', phone: '9876543210' });

    // ...so the form's values are applied by a plain update, which is
    // idempotent and leaves the username the first attempt generated alone.
    expect(mockUpdate).toHaveBeenCalledWith({
      name: 'Nishadh',
      role: 'both',
      phone: '9876543210',
    });
    expect(mockUpdate.mock.calls[0][0]).not.toHaveProperty('username');
    expect(mockEq).toHaveBeenCalledWith('id', 'u1');
  });

  it('mirrors signup metadata so the row can be rebuilt if it goes missing', async () => {
    await authApi.completeGoogleProfile({
      userId: 'u1',
      email: 'new@gmail.com',
      name: 'Nishadh',
      phone: '9876543210',
    });
    expect(mockUpdateUser).toHaveBeenCalledWith({
      data: { full_name: 'Nishadh', role: 'both', phone: '9876543210' },
    });
  });

  it('maps a unique-constraint hit to a message that names the field', async () => {
    mockUpsert.mockResolvedValue({
      error: { code: '23505', message: 'duplicate key value violates unique constraint "profiles_phone_key"' },
    });

    await expect(
      authApi.completeGoogleProfile({
        userId: 'u1',
        email: 'new@gmail.com',
        name: 'Nishadh',
        phone: '9876543210',
      }),
    ).rejects.toThrow(/phone number is already linked to another account/);
  });
});
