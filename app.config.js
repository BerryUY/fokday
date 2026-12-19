// Fills app.json with values that live outside the repo: a local .env for development,
// and EAS environment variables for cloud builds. These values are public (they ship inside
// the app), but the repo keeps none of them. Variable names are listed in .env.example.

const TEST_ADMOB_ANDROID_APP_ID = 'ca-app-pub-3940256099942544~3347511713';

module.exports = ({ config }) => ({
  ...config,
  plugins: (config.plugins ?? []).map((plugin) =>
    Array.isArray(plugin) && plugin[0] === 'react-native-google-mobile-ads'
      ? [
          plugin[0],
          {
            ...plugin[1],
            androidAppId: process.env.ADMOB_ANDROID_APP_ID || TEST_ADMOB_ANDROID_APP_ID,
          },
        ]
      : plugin
  ),
});
