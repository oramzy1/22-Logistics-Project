// Full-screen confetti: two bursts from the lower corners, then a light fall
// from the top. Each piece slows in the air, flutters and turns as it drops.
import React, { useEffect, useState } from "react";
import { StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing, SharedValue, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming,
} from "react-native-reanimated";

const COLORS = ["#E4C77B", "#C99A2E", "#FFF1C9", "#0B1B2B", "#2F6FED", "#10B981", "#F97316", "#EF4444", "#EC4899"];
const SECONDS = 6.5;
const BURST = 70; // pieces from each corner
const FALL = 60;

type Piece = {
  x: number; y: number; // start
  vx: number; vy: number; // launch speed, px per second
  delay: number;
  drag: number; // how quickly the launch speed is lost
  fall: number; // steady falling speed
  sway: number; swaySpeed: number;
  flip: number; spin: number; phase: number;
  width: number; height: number; radius: number; color: string;
};

const between = (a: number, b: number) => a + Math.random() * (b - a);

function makePieces(w: number, h: number): Piece[] {
  const piece = (from: Pick<Piece, "x" | "y" | "vx" | "vy" | "delay">): Piece => {
    const kind = Math.random();
    const size = between(7, 12);
    // Mostly paper strips, with some dots and a few long ribbons
    const shape =
      kind < 0.65 ? { width: size, height: size * between(1.3, 1.9), radius: 1.5 }
      : kind < 0.85 ? { width: size, height: size, radius: size / 2 }
      : { width: 4, height: between(20, 30), radius: 2 };
    return {
      ...from, ...shape,
      drag: between(1.5, 2.3),
      fall: between(130, 250),
      sway: between(8, 28),
      swaySpeed: between(1.5, 3.5),
      flip: between(3, 9) * (Math.random() < 0.5 ? -1 : 1),
      spin: between(-2.5, 2.5),
      phase: between(0, Math.PI * 2),
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
    };
  };
  const corner = (side: 1 | -1) => () => {
    const angle = between(48, 86) * (Math.PI / 180);
    const speed = h * between(1.0, 2.5);
    return piece({
      x: side === 1 ? -10 : w + 10,
      y: h * 0.78,
      vx: Math.cos(angle) * speed * side,
      vy: -Math.sin(angle) * speed,
      delay: between(0, 0.25),
    });
  };
  return [
    ...Array.from({ length: BURST }, corner(1)),
    ...Array.from({ length: BURST }, corner(-1)),
    ...Array.from({ length: FALL }, () =>
      piece({ x: between(0, w), y: -40, vx: between(-40, 40), vy: 0, delay: between(0.5, 2.6) })),
  ];
}

function ConfettiPiece({ p, clock }: { p: Piece; clock: SharedValue<number> }) {
  const style = useAnimatedStyle(() => {
    const t = clock.value - p.delay;
    if (t <= 0) return { opacity: 0 };
    const slowed = (1 - Math.exp(-p.drag * t)) / p.drag;
    return {
      opacity: Math.min(1, (SECONDS - clock.value) / 0.8),
      transform: [
        { translateX: p.x + p.vx * slowed + p.sway * Math.sin(p.swaySpeed * t + p.phase) },
        { translateY: p.y + (p.vy - p.fall) * slowed + p.fall * t },
        { rotateZ: `${p.phase + p.spin * t}rad` },
        { rotateX: `${p.phase + p.flip * t}rad` },
      ],
    };
  });
  return (
    <Animated.View
      style={[styles.piece, { width: p.width, height: p.height, borderRadius: p.radius, backgroundColor: p.color }, style]}
    />
  );
}

export function Confetti() {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const [pieces] = useState(() => makePieces(width, height));
  const [done, setDone] = useState(false);
  const clock = useSharedValue(0);

  useEffect(() => {
    clock.value = withTiming(SECONDS, { duration: SECONDS * 1000, easing: Easing.linear });
    const t = setTimeout(() => setDone(true), SECONDS * 1000 + 200);
    return () => clearTimeout(t);
  }, [clock]);

  if (reduceMotion || done) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {pieces.map((p, i) => <ConfettiPiece key={i} p={p} clock={clock} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  piece: { position: "absolute", left: 0, top: 0 },
});
