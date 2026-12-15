const { withDangerousMod } = require('@expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARKER = '# BOKK TV expo-video & Media3 keep rules';

const PROGUARD_RULES = `
${MARKER}
-keep class expo.modules.video.** { *; }
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**
-keep class okhttp3.** { *; }
-keep class okio.** { *; }
-dontwarn okhttp3.**
-dontwarn okio.**
-keep class com.google.common.** { *; }
-dontwarn com.google.errorprone.annotations.**
-keep class expo.modules.lineargradient.** { *; }
-keep class expo.modules.keepawake.** { *; }
`;

const withVideoProguard = (config) => {
  return withDangerousMod(config, [
    'android',
    async (config) => {
      const proguardPath = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'proguard-rules.pro'
      );
      if (fs.existsSync(proguardPath)) {
        const current = fs.readFileSync(proguardPath, 'utf8');
        if (!current.includes(MARKER)) {
          fs.writeFileSync(proguardPath, current + '\n' + PROGUARD_RULES, 'utf8');
        }
      } else {
        fs.writeFileSync(proguardPath, PROGUARD_RULES.trimStart(), 'utf8');
      }
      return config;
    },
  ]);
};

module.exports = withVideoProguard;

