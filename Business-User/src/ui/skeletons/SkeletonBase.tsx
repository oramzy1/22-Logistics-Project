// Skeleton placeholders.
// One shared opacity pulse on the native driver drives every box on screen.
// (The old moti shimmer ran a reanimated loop plus a gradient per box, which made
// tab switches stutter, especially on iOS.)
import { useEffect } from 'react';
import { Animated, DimensionValue, Easing, View } from 'react-native';
import { useAppTheme } from '../useAppTheme';

type Props = {
  width: DimensionValue;
  height: DimensionValue;
  radius?: number;
};

const pulse = new Animated.Value(1);
const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] });
let users = 0;
let loop: Animated.CompositeAnimation | null = null;

function startPulse() {
  users += 1;
  if (loop) return;
  loop = Animated.loop(
    Animated.sequence([
      Animated.timing(pulse, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]),
  );
  loop.start();
}

function stopPulse() {
  users = Math.max(0, users - 1);
  if (users === 0 && loop) {
    loop.stop();
    loop = null;
    pulse.setValue(1);
  }
}

export function SkeletonBox({ width, height, radius = 8 }: Props) {
  const { isDark } = useAppTheme();
  useEffect(() => {
    startPulse();
    return stopPulse;
  }, []);
  return (
    <Animated.View
      style={{
        width,
        height,
        borderRadius: radius,
        backgroundColor: isDark ? '#2A2A2A' : '#E5E7EB',
        opacity,
      }}
    />
  );
}

export function SkeletonSpacer({ height = 12 }: { height?: number }) {
  return <View style={{ height }} />;
}
