// The logo screen at launch. It matches the phone's own startup screen
// (expo-splash-screen in app.json) in colour, logo and size, so one fades into the other.
import * as ExpoSplash from "expo-splash-screen";
import { ActivityIndicator, Image, StyleSheet, useColorScheme, View } from "react-native";

export function BrandSplash() {
  const dark = useColorScheme() === "dark";
  return (
    <View style={[styles.container, { backgroundColor: dark ? "#121212" : "#F9F6F0" }]} onLayout={() => ExpoSplash.hideAsync().catch(() => {})}>
      <Image
        source={dark ? require("../../assets/images/22LogisticsLogo-dark.png") : require("../../assets/images/22LogisticsLogo.png")}
        style={styles.logo}
        resizeMode="contain"
        fadeDuration={0}
      />
      <ActivityIndicator size="small" color="#E4C77B" style={styles.spinner} />
    </View>
  );
}

const styles = StyleSheet.create({
  // Keep the colours above and this size in step with app.json.
  container: { flex: 1, alignItems: "center", justifyContent: "center" },
  logo: { width: 141, height: 130 },
  spinner: { position: "absolute", bottom: 80 },
});
