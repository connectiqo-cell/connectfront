import { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Image,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import Toast from 'react-native-simple-toast';
import CosmicBackground from '../../components/CosmicBackground';
import CosmicButton from '../../components/CosmicButton';
import GoogleAuthButton from '../../components/GoogleAuthButton';
import { GOOGLE_SIGN_IN_AVAILABLE } from '../../utils/googleAuth';
import { useTheme, useThemedStyles } from '../../hooks/useTheme';
import { createAuthFormStyles } from '../../utils/authFormStyles';
import { authApi } from '../../api/authApi';
import { useGoogleAuth } from '../../hooks/useGoogleAuth';
import { useAppleAuth } from '../../hooks/useAppleAuth';
import AppleAuthButton from '../../components/AppleAuthButton';
import { APPLE_SIGN_IN_AVAILABLE } from '../../utils/appleAuth';
import { SCREEN_NAMES } from '../../navigators/screenNames';
import { getBrandLogo } from '../../utils/brandLogo';
import { PRIVACY_URL, TERMS_URL } from '../../constants/legal';

export default function LoginScreen({ navigation }) {
  const styles = useThemedStyles(createThemedStyles);
  const { theme, isDark } = useTheme();
  const C = theme.colors;
  const PURPLE_LINK = C.buttons.nebulaGradient[0];
  const cursorColor = theme.mode === 'light' ? C.text.primary : '#ffffff';
  const brandLogo = getBrandLogo(isDark);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loginError, setLoginError] = useState('');
  const { googleBusy, startGoogleAuth } = useGoogleAuth(setLoginError);
  const { appleBusy, startAppleAuth } = useAppleAuth(setLoginError);
  const busy = loading || googleBusy || appleBusy;

  const handleEmailChange = (text) => {
    setEmail(text);
    if (loginError) setLoginError('');
  };

  const handlePasswordChange = (text) => {
    setPassword(text);
    if (loginError) setLoginError('');
  };

  const handleLogin = async () => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail) {
      setLoginError('Please enter your email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setLoginError('Please enter a valid email address.');
      return;
    }
    if (!password) {
      setLoginError('Please enter your password.');
      return;
    }

    setLoginError('');
    setLoading(true);
    try {
      await authApi.signIn({ email: trimmedEmail, password });
      Toast.show('Signed in successfully!');
    } catch (error) {
      console.warn('Login failed:', error?.message);
      setLoginError(error?.message || 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <CosmicBackground style={styles.background}>
      <SafeAreaView style={styles.overlay} edges={['top', 'bottom']}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.header}>
            <Image source={brandLogo} style={styles.logoIcon} resizeMode="contain" />
            <Text style={styles.title}>Welcome Back</Text>
            <Text style={styles.subtitle}>Sign in to continue</Text>
          </View>

          <View style={styles.formContainer}>
            {!!loginError && (
              <View style={styles.errorBanner}>
                <MaterialIcons name="error-outline" size={18} color="#ef4444" style={styles.errorIcon} />
                <Text style={styles.errorText}>{loginError}</Text>
                <TouchableOpacity onPress={() => setLoginError('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <MaterialIcons name="close" size={16} color="#ef4444" />
                </TouchableOpacity>
              </View>
            )}

            <View style={styles.inputWrapper}>
              <View style={styles.inputIconSlot}>
                <MaterialIcons name="email" size={20} color={C.text.secondary} />
              </View>
              <TextInput
                placeholder="Email Address"
                placeholderTextColor={C.text.muted}
                style={styles.input}
                value={email}
                onChangeText={handleEmailChange}
                autoCapitalize="none"
                keyboardType="email-address"
                editable={!loading}
                cursorColor={cursorColor}
                selectionColor={PURPLE_LINK}
                selectionHandleColor="transparent"
                underlineColorAndroid="transparent"
              />
            </View>

            <View style={styles.inputWrapper}>
              <View style={styles.inputIconSlot}>
                <MaterialIcons name="lock" size={20} color={C.text.secondary} />
              </View>
              <TextInput
                placeholder="Password"
                placeholderTextColor={C.text.muted}
                style={styles.input}
                value={password}
                onChangeText={handlePasswordChange}
                secureTextEntry={!showPassword}
                editable={!loading}
                cursorColor={cursorColor}
                selectionColor={PURPLE_LINK}
                selectionHandleColor="transparent"
                underlineColorAndroid="transparent"
              />
              <TouchableOpacity
                onPress={() => setShowPassword(!showPassword)}
                disabled={loading}
                style={styles.eyeIcon}
              >
                <MaterialIcons
                  name={showPassword ? 'visibility' : 'visibility-off'}
                  size={20}
                  color={C.text.secondary}
                />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => navigation.navigate(SCREEN_NAMES.ForgotPassword)}
              disabled={loading}
              style={styles.forgotWrap}
            >
              <Text style={styles.forgotText}>Forgot Password?</Text>
            </TouchableOpacity>

            <CosmicButton
              label={loading ? 'Signing in…' : 'Sign In'}
              variant="nebula"
              onPress={handleLogin}
              disabled={busy}
              loading={loading}
              style={styles.loginBtn}
            />

            {GOOGLE_SIGN_IN_AVAILABLE || APPLE_SIGN_IN_AVAILABLE ? (
              <>
                <View style={styles.orRow}>
                  <View style={styles.orLine} />
                  <Text style={styles.orText}>or</Text>
                  <View style={styles.orLine} />
                </View>

                {GOOGLE_SIGN_IN_AVAILABLE ? (
                  <GoogleAuthButton
                    onPress={startGoogleAuth}
                    loading={googleBusy}
                    disabled={busy}
                    style={styles.googleBtn}
                  />
                ) : null}

                {/* Required by App Store Review Guideline 4.8 wherever a
                    third-party login sets up the account — iOS only. */}
                {APPLE_SIGN_IN_AVAILABLE ? (
                  <AppleAuthButton
                    onPress={startAppleAuth}
                    loading={appleBusy}
                    disabled={busy}
                    style={styles.appleBtn}
                  />
                ) : null}
              </>
            ) : null}

            <Text style={styles.termsText}>
              By signing in you agree to our{' '}
              <Text
                style={styles.termsLink}
                onPress={() => Linking.openURL(TERMS_URL)}
              >
                Terms of Use (EULA)
              </Text>{' '}
              and{' '}
              <Text
                style={styles.termsLink}
                onPress={() => Linking.openURL(PRIVACY_URL)}
              >
                Privacy Policy
              </Text>
              .
            </Text>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerText}>Don't have an account?</Text>
            <TouchableOpacity
              onPress={() => navigation.navigate('Signup_Screen')}
              disabled={loading}
            >
              <Text style={styles.signupLink}>Create one</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            onPress={() => navigation.goBack()}
            disabled={loading}
            style={styles.backButton}
          >
            <Text style={styles.backButtonText}>← Back</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    </CosmicBackground>
  );
}

function createThemedStyles(theme) {
  const T = theme;
  const C = theme.colors;
  const PURPLE_LINK = C.buttons.nebulaGradient[0];
  const GOLD = C.accent.primary;
  const form = createAuthFormStyles(theme);

  return StyleSheet.create({
    termsText: {
      marginTop: 14,
      textAlign: 'center',
      ...T.typography.bodySm,
      color: C.text.secondary,
      lineHeight: 18,
    },
    termsLink: {
      color: PURPLE_LINK,
      fontWeight: '700',
    },
    background: { flex: 1 },
    overlay: { flex: 1 },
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
    },
    formContainer: {
      marginBottom: T.spacing.xxxl,
    },
    errorBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: 'rgba(239,68,68,0.1)',
      borderWidth: 1,
      borderColor: 'rgba(239,68,68,0.35)',
      borderRadius: 12,
      paddingVertical: 10,
      paddingHorizontal: 14,
      marginBottom: T.spacing.md,
      gap: 8,
    },
    errorIcon: {
      flexShrink: 0,
    },
    errorText: {
      flex: 1,
      fontSize: 13,
      color: '#ef4444',
      lineHeight: 18,
      fontWeight: '500',
    },
    inputWrapper: form.inputWrapper,
    inputIconSlot: form.inputIconSlot,
    input: form.input,
    eyeIcon: form.eyeIcon,
    forgotWrap: {
      alignSelf: 'flex-end',
      marginBottom: T.spacing.lg,
      marginTop: T.spacing.sm,
    },
    forgotText: {
      ...T.typography.bodySm,
      color: GOLD,
      fontWeight: '600',
    },
    loginBtn: {
      marginTop: T.spacing.lg,
      ...form.fullWidthButton,
    },
    orRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: T.spacing.md,
      marginTop: T.spacing.lg,
      marginBottom: T.spacing.sm,
    },
    orLine: {
      flex: 1,
      height: StyleSheet.hairlineWidth,
      backgroundColor: C.border.light,
    },
    orText: {
      ...T.typography.bodyXs,
      color: C.text.muted,
      textTransform: 'uppercase',
      letterSpacing: 1,
    },
    googleBtn: {
      marginTop: T.spacing.sm,
      ...form.fullWidthButton,
    },
    appleBtn: {
      marginTop: T.spacing.sm,
      ...form.fullWidthButton,
    },
    footer: {
      flexDirection: 'row',
      justifyContent: 'center',
      alignItems: 'center',
      marginBottom: T.spacing.xl,
      gap: T.spacing.sm,
    },
    footerText: {
      ...T.typography.bodySm,
      color: C.text.secondary,
    },
    signupLink: {
      ...T.typography.bodySm,
      color: PURPLE_LINK,
      fontWeight: '600',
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
