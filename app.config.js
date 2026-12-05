// Native map credentials are injected at build time from the EAS environment.
// Never commit API keys or expose them through EXPO_PUBLIC variables.
module.exports = ({ config }) => {
  const androidMapsKey = process.env.GOOGLE_MAPS_ANDROID_API_KEY?.trim();
  const android = { ...(config.android || {}) };
  const nativeConfig = { ...(android.config || {}) };

  // Remove any stale/empty key from app.json; add only an owner-managed build secret.
  delete nativeConfig.googleMaps;
  if (androidMapsKey) {
    nativeConfig.googleMaps = { apiKey: androidMapsKey };
  }

  android.config = nativeConfig;
  return { ...config, android };
};
