// Google sign-in on iOS pulls in AppCheckCore, a Swift pod. "pod install" fails
// unless these two pods it uses are installed with modular headers.
const { withPodfileProperties } = require("expo/config-plugins");

const PODS = ["GoogleUtilities", "RecaptchaInterop"];

module.exports = (config) =>
  withPodfileProperties(config, (c) => {
    const others = JSON.parse(c.modResults["apple.extraPods"] ?? "[]").filter((p) => !PODS.includes(p.name));
    c.modResults["apple.extraPods"] = JSON.stringify([...others, ...PODS.map((name) => ({ name, modular_headers: true }))]);
    return c;
  });
