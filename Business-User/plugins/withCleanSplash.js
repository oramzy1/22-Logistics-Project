// Fixes the Android startup screen that expo-splash-screen generates:
// - The logo gets a see-through background. Some phones (Xiaomi) change the
//   startup colour themselves in dark mode, and a filled one then shows as a box.
// - Automatic darkening is off; the app has its own dark colours.
// Keep this listed before expo-splash-screen in app.json: config changes listed
// earlier are applied later, and that plugin writes the same files.
const fs = require("fs");
const path = require("path");
const { generateImageAsync, generateImageBackgroundAsync, compositeImagesAsync } = require("@expo/image-utils");
const { AndroidConfig, withAndroidStyles, withDangerousMod } = require("expo/config-plugins");

const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const CANVAS = 288; // Android's startup icon size in dp

async function writeLogo(projectRoot, src, imageWidth, folder) {
  for (const [density, scale] of Object.entries(DENSITIES)) {
    const canvas = CANVAS * scale;
    const size = Math.round(imageWidth * scale);
    const background = await generateImageBackgroundAsync({ width: canvas, height: canvas, backgroundColor: "transparent", resizeMode: "cover" });
    const { source: foreground } = await generateImageAsync(
      { projectRoot, cacheType: "splash-android-clear" },
      { src, resizeMode: "contain", width: size, height: size, backgroundColor: "transparent" },
    );
    const at = Math.round((canvas - size) / 2);
    const dir = path.join(projectRoot, "android/app/src/main/res", `${folder}-${density}`);
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(path.join(dir, "splashscreen_logo.png"), await compositeImagesAsync({ background, foreground, x: at, y: at }));
  }
}

module.exports = (config) => {
  const splash = config.plugins.find((p) => Array.isArray(p) && p[0] === "expo-splash-screen")[1];

  config = withDangerousMod(config, ["android", async (c) => {
    const { projectRoot } = c.modRequest;
    await writeLogo(projectRoot, splash.image, splash.imageWidth, "drawable");
    await writeLogo(projectRoot, splash.dark.image, splash.imageWidth, "drawable-night");
    return c;
  }]);

  return withAndroidStyles(config, (c) => {
    for (const style of c.modResults.resources.style ?? []) {
      if (!["AppTheme", "Theme.App.SplashScreen"].includes(style.$.name)) continue;
      c.modResults = AndroidConfig.Styles.assignStylesValue(c.modResults, {
        add: true,
        parent: style.$,
        name: "android:forceDarkAllowed",
        value: "false",
      });
    }
    return c;
  });
};
