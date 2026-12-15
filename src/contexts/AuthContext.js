import { createContext, useState, useEffect, useMemo, useCallback } from 'react';
import { Alert, Platform } from 'react-native';
import { supabase, readStoredSession } from '../lib/supabase';
import { authApi, EMAIL_TAKEN_MESSAGE } from '../api/authApi';
import { registerFcmToken } from '../utils/fcmToken';
import { recordAppBuild } from '../utils/forceUpdate';
import { isMentorFreezeActive } from '../utils/mentorFreeze';
import { needsPhoneNumber } from '../utils/phone';

export const AuthContext = createContext();

// Short, because a timeout now falls back to the persisted session instead of
// dumping the user on Welcome — no reason to stare at the splash for 10s.
const SESSION_BOOTSTRAP_TIMEOUT_MS = 4000;

function withTimeout(promise, ms, label = 'Operation') {
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]);
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [mentorFreeze, setMentorFreeze] = useState(null);
  // mentor_profiles.profile_completeness, maintained by the DB's
  // creator_profile_completeness(). 100 means "nothing to nag about": a
  // learner has no mentor row, and a failed read must not invent a warning.
  const [profileCompleteness, setProfileCompleteness] = useState(100);
  const [loading, setLoading] = useState(true);
  const [pendingPasswordReset, setPendingPasswordReset] = useState(false);
  // Set whenever a signed-in account is missing its phone number, so
  // RootNavigator holds it on CompleteProfile. Two cases reach it:
  //   - a brand-new Google sign-in, which has no profiles row at all
  //     (googleSignupUser is set, and the screen collects name + phone)
  //   - an existing profile whose phone is blank (googleSignupUser stays
  //     null, and the screen asks only for the number)
  const [needsProfileSetup, setNeedsProfileSetup] = useState(false);
  const [googleSignupUser, setGoogleSignupUser] = useState(null);

  useEffect(() => {
    let cancelled = false;

    const clearLoading = () => {
      if (!cancelled) setLoading(false);
    };

    const adoptSession = (next) => {
      if (cancelled) return;
      if (next?.user) {
        setSession(next);
        setUser(next.user);
        // Do not block app startup on profile query.
        fetchProfile(next.user.id);
      } else {
        setSession(null);
        setUser(null);
        setProfile(null);
        setNeedsProfileSetup(false);
        setGoogleSignupUser(null);
      }
    };

    const bootstrapSession = async () => {
      try {
        const { data: { session: initialSession }, error } = await withTimeout(
          supabase.auth.getSession(),
          SESSION_BOOTSTRAP_TIMEOUT_MS,
          'Session bootstrap',
        );
        if (error) throw error;
        adoptSession(initialSession);
      } catch (error) {
        // Slow/offline network: getSession() stalls refreshing an expired token.
        // Treating that as signed-out flashed Welcome, then jumped to Home once
        // the refresh landed. The stored session is the truth; keep the user in.
        console.warn('⚠️ Session bootstrap failed, using stored session:', error?.message || error);
        adoptSession(await readStoredSession());
      } finally {
        clearLoading();
      }
    };

    bootstrapSession();

    const { data: listener } = supabase.auth.onAuthStateChange(
      async (event, newSession) => {
        if (cancelled) return;
        if (newSession?.user) {
          setSession(newSession);
          setUser(newSession.user);
          // TOKEN_REFRESHED fires on a timer and every time the app returns to
          // the foreground - it is a fresh access token for the same user, not
          // a reason to re-read the profile, get_my_phone() and the mentor
          // freeze row. Session/user state still updates, so the new JWT is
          // used. (Same guard as the web portal's AuthContext.)
          if (event !== 'TOKEN_REFRESHED') {
            fetchProfile(newSession.user.id);
          }
        } else {
          setSession(null);
          setUser(null);
          setProfile(null);
          setNeedsProfileSetup(false);
          setGoogleSignupUser(null);
        }
        clearLoading();
      },
    );

    return () => {
      cancelled = true;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  const recoverProfile = async (userId, authUser) => {
    try {
      if (!authUser?.email) return false;
      const prefix = authUser.email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '').substring(0, 15);
      const username = `${prefix}_${Math.random().toString(36).substring(2, 6)}`;
      // upsert, not insert: a retry after a half-finished recovery must land on
      // the same row instead of a bare primary-key conflict.
      const { error } = await supabase.from('profiles').upsert({
        id: userId,
        // See authApi.createProfile: the signup-to-sheet trigger reads this
        // from the inserted row, so it has to be set here too.
        app_platform: Platform.OS,
        email: authUser.email,
        name: authUser.user_metadata?.full_name || authUser.email.split('@')[0],
        // Signup stores role in metadata; the row may be recovered here before
        // SignupScreen's own createProfile() runs after OTP verification.
        role: authUser.user_metadata?.role || 'learner',
        // Collected at signup and kept in metadata, so a recovered row is not
        // missing the number the signup form made mandatory.
        ...(authUser.user_metadata?.phone && { phone: authUser.user_metadata.phone }),
        username,
        created_at: new Date().toISOString(),
      }, { onConflict: 'id', ignoreDuplicates: true });
      // 23505 = row already exists (signup's createProfile got there first).
      return !error || error.code === '23505';
    } catch {
      return false;
    }
  };

  const fetchProfile = async (userId) => {
    recordAppBuild(userId);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, role, name, email, avatar_url, created_at, is_frozen, fcm_token, username, deleted_at, app_build, app_platform')
        .eq('id', userId)
        .single()
        .abortSignal(controller.signal);

      clearTimeout(timeoutId);

      if (error) {
        console.warn('⚠️ Profile fetch error:', error.message, error.code || '');

        if (error.code === 'PGRST116' || error.message.includes('not found')) {
          const { data: { user: authUser } } = await supabase.auth.getUser();

          // A brand-new OAuth sign-in: signed in, but with no profiles row.
          // Google gives us a name and email but never a phone number, so this
          // user has to finish their profile before anything else — recovering
          // a silent `role: 'learner'` row here would skip that screen and
          // leave the number blank forever.
          //
          // Same discriminator the web portal's AuthContext uses: provider is
          // 'email' only for password signups, which are the race this
          // recovery exists for in the first place.
          if (authUser?.app_metadata?.provider !== 'email') {
            // Google does not merge into an existing email/password account
            // unless that account's email is already verified, so the same
            // address can arrive here under a second auth.users id. Letting
            // that reach the finish-profile step just produces a confusing
            // constraint error on save, so stop it now and send them back to
            // the method they originally signed up with.
            if (await authApi.emailTakenByOtherAccount()) {
              await supabase.auth.signOut();
              setSession(null);
              setUser(null);
              setProfile(null);
              setMentorFreeze(null);
              setNeedsProfileSetup(false);
              setLoading(false);
              Alert.alert('Email already registered', EMAIL_TAKEN_MESSAGE);
              return;
            }
            setGoogleSignupUser(authUser);
            setNeedsProfileSetup(true);
            setLoading(false);
            return;
          }

          // Auth user exists but profile is missing — attempt to recreate it
          // so the user is not permanently locked out (e.g. after a partial deletion)
          const recovered = await recoverProfile(userId, authUser);
          if (recovered) {
            fetchProfile(userId);
            return;
          }
          // Recovery failed — clear everything locally (server signOut may fail if
          // auth user was already deleted, so use scope:'local' to avoid the round-trip)
          await supabase.auth.signOut({ scope: 'local' });
          setSession(null);
          setUser(null);
          setProfile(null);
          setMentorFreeze(null);
          setLoading(false);
          return;
        }
        setLoading(false);
        return;
      }

      if (!data) {
        console.warn('⚠️ No profile data returned for userId:', userId);
        setProfile(null);
        setMentorFreeze(null);
      } else {
        if (data.is_frozen === true) {
          console.warn('🧊 Profile is frozen — signing out');
          await supabase.auth.signOut();
          setSession(null);
          setUser(null);
          setProfile(null);
          setMentorFreeze(null);
          Alert.alert(
            'Account suspended',
            'This account has been frozen by an administrator. Contact support if you believe this is a mistake.'
          );
          setLoading(false);
          return;
        }
        // phone is read-restricted on profiles - only this RPC returns your own number.
        const { data: ownPhone, error: phoneError } = await supabase.rpc('get_my_phone');
        setProfile({ ...data, phone: ownPhone ?? null });
        // A signed-in account with no number is held on CompleteProfile until it
        // has one. This catches more than a fresh Google sign-in: an older
        // account created before the number was mandatory, a row recovered by
        // recoverProfile() from metadata that had no phone, or a profile whose
        // number was cleared. googleSignupUser stays null, so the screen reads
        // the existing profile and only asks for the one missing field.
        //
        // Fails OPEN on an RPC error: get_my_phone() returning an error means
        // "unknown", not "missing", and a transient failure must never lock
        // every user out of the app behind this gate.
        setNeedsProfileSetup(needsPhoneNumber(ownPhone, phoneError));
        setGoogleSignupUser(null);
        registerFcmToken(userId);

        // Mentor-side freeze (does not sign out — learner features stay available).
        try {
          const { data: mentorRow } = await supabase
            .from('mentor_profiles')
            .select('mentor_frozen, mentor_frozen_until, mentor_freeze_reason, profile_completeness')
            .eq('id', userId)
            .maybeSingle();
          setProfileCompleteness(mentorRow?.profile_completeness ?? 100);
          if (mentorRow && isMentorFreezeActive(mentorRow)) {
            setMentorFreeze({
              active: true,
              until: mentorRow.mentor_frozen_until,
              reason: mentorRow.mentor_freeze_reason,
            });
          } else {
            setMentorFreeze(null);
          }
        } catch (freezeErr) {
          console.warn('⚠️ Mentor freeze status fetch failed:', freezeErr?.message || freezeErr);
          setMentorFreeze(null);
          setProfileCompleteness(100);
        }
      }
      setLoading(false);
    } catch (error) {
      clearTimeout(timeoutId);
      if (error.name === 'AbortError') {
        console.warn('⚠️ Profile fetch timed out after 8s');
        setLoading(false);
        return;
      }
      console.error('❌ Profile fetch exception:', error.message);
      setLoading(false);
    }
  };

  const signOut = useCallback(async () => {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      setSession(null);
      setUser(null);
      setProfile(null);
      setMentorFreeze(null);
      setNeedsProfileSetup(false);
      setGoogleSignupUser(null);
    } catch (error) {
      console.error('Sign out error:', error);
      throw error;
    }
  }, []);

  const refreshProfile = useCallback(() => {
    if (user) fetchProfile(user.id);
  }, [user]);

  const value = useMemo(
    () => ({
      session,
      user,
      profile,
      mentorFreeze,
      isMentorSideFrozen: Boolean(mentorFreeze?.active),
      profileCompleteness,
      loading,
      signOut,
      refreshProfile,
      pendingPasswordReset,
      setPendingPasswordReset,
      needsProfileSetup,
      googleSignupUser,
    }),
    [
      session,
      user,
      profile,
      mentorFreeze,
      profileCompleteness,
      loading,
      signOut,
      refreshProfile,
      pendingPasswordReset,
      needsProfileSetup,
      googleSignupUser,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
