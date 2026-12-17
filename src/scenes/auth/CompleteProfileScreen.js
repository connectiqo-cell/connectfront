import { useContext, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Image,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import Toast from 'react-native-simple-toast';
import CosmicBackground from '../../components/CosmicBackground';
import CosmicButton from '../../components/CosmicButton';
import { AuthContext } from '../../contexts/AuthContext';
import { useTheme, useThemedStyles } from '../../hooks/useTheme';
import { createAuthFormStyles } from '../../utils/authFormStyles';
import { authApi } from '../../api/authApi';
import { profileApi } from '../../api/profileApi';
import { getBrandLogo } from '../../utils/brandLogo';
import { googleDisplayName } from '../../utils/googleAuth';
import { appleDisplayName } from '../../utils/appleAuth';
import { ANY_PHONE_MAX_LENGTH, anyPhoneError, sanitizeAnyPhoneInput } from '../../utils/phone';
import { PRIVACY_URL, TERMS_URL } from '../../constants/legal';

/**
 * Collects the phone number signup makes mandatory, for the two accounts that
 * can reach the app without one. AuthContext decides which by whether a
 * profiles row already exists:
 *
 *   NEW ACCOUNT (no profiles row — a brand-new Google sign-in). Google hands
 *   us a name and email but never a number, so this asks for both and then
 *   writes exactly the rows SignupScreen does.
 *
 *   EXISTING ACCOUNT (profile loaded, phone blank — an older account from
 *   before the number was mandatory, or a row recovered without one). Name,
 *   role and the mentor/learner rows are already correct, so this asks for the
 *   number alone and touches nothing else. Writing role here would silently
 *   promote a 'learner' to 'both'.
 *
 * No creator/brand role picker, unlike the web portal: this app only serves
 * creators and learners (brands post campaigns on the web), and signup
 * hardcodes role 'both' for the same reason.
 */
export default function CompleteProfileScreen() {
  const styles = useThemedStyles(createThemedStyles);
  const { theme, isDark } = useTheme();
  const { googleSignupUser, user, profile, refreshProfile, signOut } = useContext(AuthContext);
  const C = theme.colors;
  const PURPLE_LINK = C.buttons.nebulaGradient[0];
  const cursorColor = theme.mode === 'light' ? C.text.primary : '#ffffff';
  const brandLogo = getBrandLogo(isDark);

  const account = googleSignupUser || user;
  const email = account?.email || profile?.email || '';
  // The row exists and is complete apart from the number, so only ask for it.
  const phoneOnly = Boolean(profile?.id);

  // Apple only sends a name on the very first authorization, and never for a
  // user who chose "Hide My Email" — appleDisplayName declines to prefill the
  // relay's random local part, where Google's falls back to the email.
  const isApple = account?.app_metadata?.provider === 'apple';
  const [name, setName] = useState(
    profile?.name || (isApple ? appleDisplayName(account) : googleDisplayName(account)),
  );
  const [phone, setPhone] = useState('');
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const clearError = field => errors[field] && setErrors(prev => ({ ...prev, [field]: null }));

  const handleSave = async () => {
    const e = {};
    if (!phoneOnly && !name.trim()) e.name = 'Name is required';
    const phoneMessage = anyPhoneError(phone);
    if (phoneMessage) e.phone = phoneMessage;
    if (Object.keys(e).length > 0) {
      setErrors(e);
      return;
    }
    if (!account?.id || (!phoneOnly && !email)) {
      Toast.show('Your session expired. Please sign in again.');
      return;
    }
    setErrors({});

    setSaving(true);
    try {
      if (phoneOnly) {
        // Phone only. No role, no name, no new rows — this account already has
        // all of those, and overwriting them here would be a silent downgrade.
        await profileApi.updateProfile({
          userId: account.id,
          phone: sanitizeAnyPhoneInput(phone),
        });
      } else {
        // Every write below is idempotent (upsert on id), so a retry after a
        // half-finished attempt lands on the same rows rather than a conflict.
        await authApi.completeGoogleProfile({
          userId: account.id,
          email,
          name: name.trim(),
          phone: sanitizeAnyPhoneInput(phone),
          role: 'both',
        });
        await Promise.all([
          profileApi.createMentorProfile(account.id),
          profileApi.createLearnerProfile(account.id),
        ]);
      }
      // Clears needsProfileSetup once the number reads back, which releases the
      // gate in RootNavigator and moves on into the app.
      refreshProfile();
    } catch (error) {
      Toast.show(error.message || 'Could not save your number. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <CosmicBackground style={styles.background}>
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.header}>
              <Image source={brandLogo} style={styles.logoIcon} resizeMode="contain" />
              <Text style={styles.title}>
                {phoneOnly ? 'Add your phone number' : 'Finish your profile'}
              </Text>
              <Text style={styles.subtitle}>
                {phoneOnly ? (
                  'Your account is missing a phone number. Add it once and you’re all set.'
                ) : (
                  <>
                    You're signed in as <Text style={styles.subtitleEmail}>{email}</Text>.
                    We just need a phone number to finish setting up your account.
                  </>
                )}
              </Text>
            </View>

            <View style={styles.formContainer}>
              {!phoneOnly && (
                <>
                  <View style={[styles.inputWrapper, errors.name && styles.inputError]}>
                    <View style={styles.inputIconSlot}>
                      <MaterialIcons name="person" size={20} color={C.text.secondary} />
                    </View>
                    <TextInput
                      placeholder="Full Name"
                      placeholderTextColor={C.text.muted}
                      style={styles.input}
                      value={name}
                      onChangeText={v => { setName(v); clearError('name'); }}
                      autoCapitalize="words"
                      editable={!saving}
                      cursorColor={cursorColor}
                      selectionColor={PURPLE_LINK}
                      selectionHandleColor="transparent"
                      underlineColorAndroid="transparent"
                    />
                  </View>
                  {errors.name ? <Text style={styles.errorText}>{errors.name}</Text> : null}
                </>
              )}

              <View style={[styles.inputWrapper, errors.phone && styles.inputError]}>
                <View style={styles.inputIconSlot}>
                  <MaterialIcons name="phone" size={20} color={C.text.secondary} />
                </View>
                <TextInput
                  placeholder="Phone Number"
                  placeholderTextColor={C.text.muted}
                  style={styles.input}
                  value={phone}
                  onChangeText={v => { setPhone(sanitizeAnyPhoneInput(v)); clearError('phone'); }}
                  keyboardType="phone-pad"
                  autoCorrect={false}
                  spellCheck={false}
                  autoFocus={phoneOnly}
                  maxLength={ANY_PHONE_MAX_LENGTH}
                  editable={!saving}
                  cursorColor={cursorColor}
                  selectionColor={PURPLE_LINK}
                  selectionHandleColor="transparent"
                  underlineColorAndroid="transparent"
                />
              </View>
              {errors.phone ? (
                <Text style={styles.errorText}>{errors.phone}</Text>
              ) : (
                <Text style={styles.hintText}>
                  Include your country code for a number outside India.
                </Text>
              )}

              {phoneOnly ? (
                <View style={styles.reasonCard}>
                  <MaterialIcons
                    name="lock-outline"
                    size={18}
                    color={C.text.secondary}
                    style={styles.reasonIcon}
                  />
                  <Text style={styles.reasonText}>
                    Used to secure your account and to reach you about
                    bookings, sessions and payouts, and to alert you to new
                    collaboration opportunities. Never shown on your profile,
                    and never shared or used for advertising.
                  </Text>
                </View>
              ) : (
                <Text style={styles.termsText}>
                  By continuing you agree to our{' '}
                  <Text style={styles.termsLink} onPress={() => Linking.openURL(TERMS_URL)}>
                    Terms of Use
                  </Text>{' '}
                  and{' '}
                  <Text style={styles.termsLink} onPress={() => Linking.openURL(PRIVACY_URL)}>
                    Privacy Policy
                  </Text>
                  .
                </Text>
              )}

              <CosmicButton
                label={saving ? 'Saving...' : phoneOnly ? 'Save and continue' : 'Continue'}
                onPress={handleSave}
                loading={saving}
                disabled={saving}
                variant="nebula"
                style={styles.submitBtn}
              />
            </View>

            <TouchableOpacity
              style={styles.backButton}
              onPress={signOut}
              disabled={saving}
            >
              <Text style={styles.backButtonText}>
                {phoneOnly ? 'Sign out' : 'Use a different account'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </CosmicBackground>
  );
}

function createThemedStyles(theme) {
  const T = theme;
  const C = theme.colors;
  const PURPLE_LINK = C.buttons.nebulaGradient[0];
  const form = createAuthFormStyles(theme);

  return StyleSheet.create({
    background: { flex: 1 },
    overlay: { flex: 1 },
    flex: { flex: 1 },
    scrollContent: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: T.spacing.lg,
      paddingVertical: T.spacing.lg,
    },
    header: {
      alignItems: 'center',
      marginBottom: T.spacing.xxxl,
    },
    logoIcon: {
      width: 72,
      height: 72,
      marginBottom: T.spacing.lg,
    },
    title: {
      ...T.typography.headingLg,
      color: C.text.primary,
      textAlign: 'center',
      fontWeight: '800',
      marginBottom: T.spacing.sm,
    },
    subtitle: {
      ...T.typography.bodySm,
      color: C.text.secondary,
      textAlign: 'center',
      paddingHorizontal: T.spacing.md,
    },
    subtitleEmail: {
      color: C.text.primary,
      fontWeight: '600',
    },
    formContainer: {
      marginBottom: T.spacing.xxl,
    },
    inputWrapper: form.inputWrapper,
    inputIconSlot: form.inputIconSlot,
    input: form.input,
    inputError: form.inputError,
    errorText: {
      ...T.typography.bodyXs,
      color: C.accent.error,
      marginTop: -T.spacing.md,
      marginBottom: T.spacing.md,
      marginLeft: T.spacing.sm,
    },
    hintText: {
      ...T.typography.bodyXs,
      color: C.text.muted,
      marginTop: -T.spacing.md,
      marginBottom: T.spacing.md,
      marginLeft: T.spacing.sm,
    },
    reasonCard: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      backgroundColor: C.surface.chip,
      borderColor: C.border.light,
      borderWidth: StyleSheet.hairlineWidth,
      borderRadius: T.borderRadius.lg,
      padding: T.spacing.md,
      marginTop: T.spacing.sm,
    },
    reasonIcon: {
      marginRight: T.spacing.sm,
      marginTop: 1,
    },
    reasonText: {
      ...T.typography.bodyXs,
      color: C.text.secondary,
      lineHeight: 17,
      flex: 1,
    },
    termsText: {
      ...T.typography.bodySm,
      color: C.text.secondary,
      lineHeight: 18,
      marginTop: T.spacing.sm,
    },
    termsLink: {
      color: PURPLE_LINK,
      fontWeight: '700',
    },
    submitBtn: {
      marginTop: T.spacing.lg,
      ...form.fullWidthButton,
    },
    backButton: {
      alignSelf: 'center',
      paddingVertical: T.spacing.md,
    },
    backButtonText: {
      ...T.typography.bodySm,
      color: PURPLE_LINK,
      fontWeight: '600',
    },
  });
}
