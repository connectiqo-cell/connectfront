import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Linking,
  Platform,
  Image,
} from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import CosmicBackground from './CosmicBackground';
import CosmicButton from './CosmicButton';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { cardFill, softBorder, softFill } from '../theme/surfaceStyles';
import { getBrandLogo } from '../utils/brandLogo';
import { checkForceUpdate } from '../utils/forceUpdate';

const STORE_NAME = Platform.OS === 'ios' ? 'App Store' : 'Play Store';

/**
 * Blocks the whole app when app_config.min_<platform>_version is above this build.
 * Anything short of a reachable backend saying "too old" renders children as usual.
 *
 * Styling note: every size here comes from the theme's typography/spacing tokens
 * and the shared CosmicButton, so this screen tracks the rest of the app
 * (Welcome, Login, CompleteProfile) instead of drifting on hardcoded values.
 */
export default function ForceUpdateGate({ children }) {
  const { theme, isDark } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const C = theme.colors;
  const brandLogo = getBrandLogo(isDark);
  const [gate, setGate] = React.useState(null);
  const [opening, setOpening] = React.useState(false);
  const [openFailed, setOpenFailed] = React.useState(false);

  React.useEffect(() => {
    checkForceUpdate().then(r => { if (r.required) setGate(r); });
  }, []);

  const openStore = React.useCallback(async () => {
    if (!gate?.storeUrl) return;
    setOpening(true);
    setOpenFailed(false);
    try {
      await Linking.openURL(gate.storeUrl);
    } catch {
      // No store app, or the link was rejected — show the url so the update is
      // still reachable instead of leaving a dead button behind.
      setOpenFailed(true);
    } finally {
      setOpening(false);
    }
  }, [gate]);

  if (!gate) return children;

  return (
    <CosmicBackground>
      <View
        style={[
          styles.wrap,
          {
            paddingTop: insets.top + theme.spacing.lg,
            paddingBottom: insets.bottom + theme.spacing.lg,
          },
        ]}
      >
        <Image source={brandLogo} style={styles.logo} resizeMode="contain" />

        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <MaterialIcons name="system-update" size={34} color={C.accent.warning} />
          </View>

          <Text style={styles.title}>Update required</Text>
          <Text style={styles.body}>{gate.message}</Text>

          {gate.minBuild ? (
            <View style={styles.buildRow}>
              <View style={styles.buildCell}>
                <Text style={styles.buildLabel}>Installed</Text>
                <Text style={styles.buildValue}>Build {gate.currentBuild}</Text>
              </View>
              <MaterialIcons name="arrow-forward" size={16} color={C.text.muted} />
              <View style={styles.buildCell}>
                <Text style={styles.buildLabel}>Required</Text>
                <Text style={[styles.buildValue, styles.buildValueTarget]}>
                  Build {gate.minBuild}
                </Text>
              </View>
            </View>
          ) : null}

          <CosmicButton
            label={opening ? 'Opening…' : `Update on ${STORE_NAME}`}
            onPress={openStore}
            loading={opening}
            disabled={opening}
            variant="primary"
            icon={opening ? undefined : 'open-in-new'}
            pill
            pressScale
            style={styles.button}
          />

          {openFailed ? (
            <View style={styles.fallbackWrap}>
              <Text style={styles.fallbackTitle}>
                Could not open the {STORE_NAME}
              </Text>
              <Text style={styles.fallbackUrl} selectable>
                {gate.storeUrl}
              </Text>
            </View>
          ) : (
            <Text style={styles.footnote}>
              This version can no longer connect securely.
            </Text>
          )}
        </View>
      </View>
    </CosmicBackground>
  );
}

function makeStyles(theme) {
  const T = theme;
  const C = theme.colors;
  return StyleSheet.create({
    wrap: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: T.spacing.lg,
    },
    logo: {
      width: 72,
      height: 72,
      marginBottom: T.spacing.lg,
    },
    card: {
      alignSelf: 'stretch',
      borderRadius: T.borderRadius.xl,
      borderWidth: 1,
      borderColor: softBorder(T),
      backgroundColor: cardFill(T),
      paddingVertical: T.spacing.xl,
      paddingHorizontal: T.spacing.lg,
      alignItems: 'center',
      ...T.shadows.medium,
    },
    iconWrap: {
      width: 72,
      height: 72,
      borderRadius: 36,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.surface.accentWarning,
      borderWidth: 1,
      borderColor: C.buttons.warningBorder,
      marginBottom: T.spacing.md,
    },
    title: {
      ...T.typography.headingMd,
      color: C.text.primary,
      textAlign: 'center',
      fontWeight: '800',
      marginBottom: T.spacing.sm,
    },
    body: {
      ...T.typography.bodyLg,
      color: C.text.secondary,
      textAlign: 'center',
    },
    buildRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: T.spacing.md,
      alignSelf: 'stretch',
      marginTop: T.spacing.lg,
      paddingVertical: T.spacing.md,
      borderRadius: T.borderRadius.md,
      backgroundColor: softFill(T),
    },
    buildCell: {
      alignItems: 'center',
      minWidth: 84,
    },
    buildLabel: {
      ...T.typography.labelSm,
      fontWeight: '700',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
      color: C.text.muted,
      marginBottom: 3,
    },
    buildValue: {
      ...T.typography.labelLg,
      color: C.text.secondary,
    },
    buildValueTarget: {
      color: C.accent.primary,
      fontWeight: '700',
    },
    button: {
      alignSelf: 'stretch',
      marginTop: T.spacing.lg,
    },
    footnote: {
      ...T.typography.bodySm,
      color: C.text.muted,
      textAlign: 'center',
      marginTop: T.spacing.md,
    },
    fallbackWrap: {
      alignSelf: 'stretch',
      marginTop: T.spacing.md,
      paddingVertical: T.spacing.md,
      paddingHorizontal: T.spacing.md,
      borderRadius: T.borderRadius.md,
      backgroundColor: softFill(T),
      alignItems: 'center',
    },
    fallbackTitle: {
      ...T.typography.labelMd,
      color: C.accent.error,
      textAlign: 'center',
      marginBottom: 2,
    },
    fallbackUrl: {
      ...T.typography.bodySm,
      color: C.text.secondary,
      textAlign: 'center',
    },
  });
}
