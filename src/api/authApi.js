import { Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import { getSupabaseErrorMessage } from '../lib/supabaseErrorHandler';
import { signInWithGoogle } from '../utils/googleAuth';
import { signInWithApple } from '../utils/appleAuth';

/** Shown when Google hands us an email that already has an account elsewhere. */
export const EMAIL_TAKEN_MESSAGE =
  "This email is already registered. Please log in with your email and password instead — " +
  "Google sign-in can't be linked to it automatically.";

function generateUsername(email) {
  const prefix = email.split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .substring(0, 15);
  const suffix = Math.random().toString(36).substring(2, 6);
  return `${prefix}_${suffix}`;
}

export const authApi = {
  /** Mirrors the web portal: only creates the auth.users row. The `profiles`
   * insert needs auth.uid() = id under RLS, so it can't happen until a session
   * exists — signUp() returns session: null while email confirmation is on.
   * Call createProfile() right away if a session came back, otherwise after
   * verifySignupOtp() succeeds. name/role ride along in user_metadata so
   * AuthContext's profile recovery builds the same row if it wins the race. */
  signUp: async ({ email, password, name, phone, role }) => {
    try {
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email,
        password,
        // phone rides along with name/role so AuthContext's profile recovery
        // can write the same row if it wins the race against createProfile().
        options: { data: { full_name: name, role, phone } },
      });
      if (authError) throw authError;

      // Already-registered guard. With email confirmation on, Supabase does not
      // error on a duplicate signup — it returns an obfuscated user with an
      // empty `identities` array so the endpoint can't be used to enumerate
      // addresses. Without this check that looked like success and dropped the
      // user on the OTP screen, waiting for a code that is never sent.
      if (authData.user && (authData.user.identities?.length ?? 0) === 0) {
        throw new Error('An account with this email already exists. Please log in instead.');
      }

      return {
        user: authData.user,
        session: authData.session,
        needsVerification: !authData.session,
      };
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Creates the `profiles` row — call only once a session exists (see signUp above).
   * ignoreDuplicates: AuthContext may already have recovered the row from metadata. */
  createProfile: async ({ userId, email, name, phone, role }) => {
    try {
      const { error } = await supabase
        .from('profiles')
        .upsert(
          {
            id: userId,
            email,
            name,
            role,
            // Writing phone is unrestricted; only broad reads of it are. Read
            // it back with the get_my_phone() RPC, never a profiles select.
            ...(phone && { phone }),
            username: generateUsername(email),
            created_at: new Date().toISOString(),
            // Stamped at insert, not left to recordAppBuild's later update:
            // the profiles AFTER INSERT trigger that syncs new signups to the
            // team's Google Sheet reads this column from NEW, so anything
            // written a second later lands in the sheet as blank.
            app_platform: Platform.OS,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        );
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Opens Google in the system browser and leaves a session behind.
   * Resolves { cancelled: true } if the user backs out — callers should just
   * stop their spinner, not show an error. Whether this account still needs a
   * phone number is decided by AuthContext, which already owns the
   * "signed in but no profiles row" case. */
  signInWithGoogle: async () => {
    try {
      return await signInWithGoogle();
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  signInWithApple: async () => {
    try {
      return await signInWithApple();
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** True when the caller's email already belongs to a DIFFERENT auth user —
   * i.e. Google minted a second account for an address that is already
   * registered, because the original account's email was never verified so
   * Supabase refused to merge them. RLS hides other users' rows, hence the
   * SECURITY DEFINER RPC (supabase/migrations/20261212110850_signup_email_conflict.sql).
   * Fails closed on a network blip: better to let the user through to the
   * finish-profile step than to lock out a legitimate new account. */
  emailTakenByOtherAccount: async () => {
    const { data, error } = await supabase.rpc('email_taken_by_other_account');
    if (error) {
      console.warn('⚠️ Email conflict check failed:', error.message);
      return false;
    }
    return data === true;
  },

  /** Finishes a brand-new Google account: Google gave us name + email, this
   * adds the phone number and the role rows that the email/password signup
   * creates. Every write here is idempotent, so a retry after a partial
   * failure (profiles row written, mentor_profiles insert dropped) just lands
   * on the same rows instead of a dead end.
   *
   * Two statements rather than one overwriting upsert: the insert generates a
   * username, and re-running an overwriting upsert would hand the user a new
   * one — breaking the profile links they have already shared. */
  completeGoogleProfile: async ({ userId, email, name, phone, role = 'both' }) => {
    try {
      const { error: insertError } = await supabase
        .from('profiles')
        .upsert(
          {
            id: userId,
            email,
            name,
            role,
            phone,
            username: generateUsername(email),
            created_at: new Date().toISOString(),
            app_platform: Platform.OS,
          },
          { onConflict: 'id', ignoreDuplicates: true },
        );
      if (insertError) throw insertError;

      // Applies the form's values whether the row was just created or already
      // existed from a previous attempt. Never touches username.
      const { error: updateError } = await supabase
        .from('profiles')
        .update({ name, role, phone })
        .eq('id', userId);
      if (updateError) throw updateError;

      // Mirrors signup metadata, so AuthContext can still rebuild this row
      // from scratch if it ever goes missing again.
      await supabase.auth.updateUser({ data: { full_name: name, role, phone } });
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Confirms the 6-digit code from the "Confirm signup" email. Must be type
   * "signup" — the type "email" used by verifyOtp is rejected for fresh signups. */
  verifySignupOtp: async (email, otp) => {
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: otp.trim(),
        type: 'signup',
      });
      if (error) throw error;
      return { user: data.user, session: data.session };
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Re-sends the signup confirmation code (e.g. the first one expired or never arrived). */
  resendSignupOtp: async (email) => {
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim().toLowerCase(),
      });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  signIn: async ({ email, password }) => {
    try {

      // Sign in with email and password
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;

      // Don't fetch profile here - let AuthContext listener do it
      // This prevents double-fetching and timeout issues
      return {
        user: data.user,
        session: data.session,
      };
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  sendPasswordResetOtp: async (email) => {
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        options: { shouldCreateUser: false },
      });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  verifyOtp: async (email, otp) => {
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: otp.trim(),
        type: 'email',
      });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updatePassword: async (newPassword) => {
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  signOut: async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },
};
