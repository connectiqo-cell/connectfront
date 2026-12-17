import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTheme } from '../hooks/useTheme';
import { PLATFORM_LAYOUT } from '../utils/platformLayout';

/**
 * Apple's mark. Their Human Interface Guidelines require the official logo and
 * exact wording on this button, and MaterialIcons has no Apple glyph — so it is
 * drawn with react-native-svg, the same approach as GoogleAuthButton.
 */
function AppleMark({ size = 18, color }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 814 1000">
      <Path
        fill={color}
        d="M788.1 340.9c-5.8 4.5-108.2 62.2-108.2 190.5 0 148.4 130.3 200.9 134.2 202.2-.6 3.2-20.7 71.9-68.7 141.9-42.8 61.6-87.5 123.1-155.5 123.1s-85.5-39.5-164-39.5c-76.5 0-103.7 40.8-165.9 40.8s-105.6-57-155.5-127C46.7 790.7 0 663 0 541.8c0-194.4 126.4-297.5 250.8-297.5 66.1 0 121.2 43.4 162.7 43.4 39.5 0 101.1-46 176.3-46 28.5 0 130.9 2.6 198.3 99.2zm-234-181.5c31.1-36.9 53.1-88.1 53.1-139.3 0-7.1-.6-14.3-1.9-20.1-50.6 1.9-110.8 33.7-147.1 75.8-28.5 32.4-55.1 83.6-55.1 135.5 0 7.8 1.3 15.6 1.9 18.1 3.2.6 8.4 1.3 13.6 1.3 45.4 0 102.5-30.4 135.5-71.3z"
      />
    </Svg>
  );
}

/**
 * "Continue with Apple" — same height and radius as CosmicButton and
 * GoogleAuthButton, so the three auth options read as one stack.
 *
 * Apple's guidelines allow a black, white or outlined button; this follows the
 * theme so it never sits invisibly on its own background.
 */
export default function AppleAuthButton({ onPress, loading = false, disabled = false, style }) {
  const { theme, isDark } = useTheme();
  const C = theme.colors;
  const isDisabled = disabled || loading;
  const height = PLATFORM_LAYOUT.buttonMinHeight;
  // Apple permits black-on-white or white-on-black; match the theme.
  const fg = isDark ? '#000000' : '#ffffff';
  const bg = isDark ? '#ffffff' : '#000000';

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.88}
      accessibilityRole="button"
      accessibilityLabel="Continue with Apple"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={[
        styles.shell,
        {
          height,
          minHeight: height,
          backgroundColor: bg,
          borderColor: isDark ? C.border.light : bg,
        },
        isDisabled && styles.disabled,
        style,
      ]}
    >
      <View style={styles.row}>
        {loading ? (
          <ActivityIndicator size="small" color={fg} />
        ) : (
          <AppleMark color={fg} />
        )}
        <Text style={[theme.typography.labelLg, styles.label, { color: fg }]}>
          Continue with Apple
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  shell: {
    borderRadius: 16,
    borderWidth: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  disabled: {
    opacity: 0.6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  label: {
    fontWeight: '700',
  },
});
