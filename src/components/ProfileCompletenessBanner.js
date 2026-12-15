import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import MaterialIcons from 'react-native-vector-icons/MaterialIcons';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../hooks/useAuth';
import { useTheme, useThemedStyles } from '../hooks/useTheme';
import { SCREEN_NAMES } from '../navigators/screenNames';

/**
 * Below this score a creator is nagged to finish their profile. Same threshold
 * as the web portal's ProfileCompletenessPromptBar, reading the same
 * mentor_profiles.profile_completeness the DB maintains — so both apps and
 * search agree on who counts as incomplete.
 */
export const MIN_PROFILE_COMPLETENESS = 70;

/** Only creators are ranked in search, so only creators are asked to finish. */
function isCreator(role) {
  return role === 'mentor' || role === 'both';
}

export function ProfileCompletenessBanner() {
  const styles = useThemedStyles(createStyles);
  const { theme } = useTheme();
  const navigation = useNavigation();
  const { profile, profileCompleteness } = useAuth();
  const [dismissed, setDismissed] = useState(false);

  const needsMore =
    isCreator(profile?.role) && profileCompleteness < MIN_PROFILE_COMPLETENESS;

  // Dismissing silences it for now, not forever: if the score drops back below
  // the threshold after being fixed, the bar speaks up again. Compared during
  // render rather than in an effect, so there is no extra pass.
  const [wasNeeded, setWasNeeded] = useState(needsMore);
  if (needsMore !== wasNeeded) {
    setWasNeeded(needsMore);
    if (needsMore) setDismissed(false);
  }

  if (!needsMore || dismissed) return null;

  return (
    <View style={styles.bar}>
      <MaterialIcons
        name="error-outline"
        size={18}
        color={theme.colors.accent.warning}
      />
      <Text style={styles.text}>
        Your profile is {profileCompleteness}% complete — finish it to appear in more searches.
      </Text>
      <Pressable
        onPress={() => navigation.navigate(SCREEN_NAMES.EditProfile)}
        style={styles.cta}
        accessibilityRole="button"
      >
        <Text style={styles.ctaText}>Complete</Text>
      </Pressable>
      <Pressable
        onPress={() => setDismissed(true)}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Dismiss"
      >
        <MaterialIcons name="close" size={16} color={theme.colors.text.muted} />
      </Pressable>
    </View>
  );
}

function createStyles(theme) {
  const C = theme.colors;
  return StyleSheet.create({
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: theme.spacing.md,
      paddingHorizontal: 12,
      paddingVertical: 10,
      borderRadius: 12,
      backgroundColor: C.surface.accentWarning,
      borderWidth: 1,
      borderColor: C.accent.warning,
    },
    text: {
      flex: 1,
      fontSize: 12,
      lineHeight: 17,
      color: C.text.primary,
    },
    cta: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 999,
      backgroundColor: C.accent.warning,
    },
    ctaText: {
      fontSize: 11,
      fontWeight: '800',
      color: C.buttons?.primaryText || '#0B1220',
    },
  });
}

export default ProfileCompletenessBanner;
