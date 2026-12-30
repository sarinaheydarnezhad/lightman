/* global __dirname */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const signingFile = process.env.LERONA_ANDROID_SIGNING_FILE
  ? path.resolve(process.env.LERONA_ANDROID_SIGNING_FILE)
  : path.join(root, '.secrets', 'android-release', 'signing.json');

if (!fs.existsSync(signingFile)) {
  console.error(
    'Restore the permanent release signing backup before building. See docs/android-release.md.',
  );
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'production', EXPO_PUBLIC_API_URL: 'https://lerona-app.com' },
    stdio: 'inherit',
    ...options,
  });
  if (result.error || result.status !== 0) {
    console.error(
      result.error ? 'Could not start the Android build tool.' : 'Android release build failed.',
    );
    process.exit(result.status || 1);
  }
}

run(process.execPath, [
  require.resolve('expo/bin/cli'),
  'prebuild',
  '--platform',
  'android',
  '--no-install',
]);
const gradleOptions = { cwd: path.join(root, 'android') };
const gradleArgs = [
  ':app:assembleRelease',
  '-PleronaMyketApks=true',
  '-PreactNativeArchitectures=armeabi-v7a,arm64-v8a',
  '--console=plain',
];
if (process.platform === 'win32') {
  run('cmd.exe', ['/d', '/s', '/c', 'gradlew.bat ' + gradleArgs.join(' ')], gradleOptions);
} else {
  run('./gradlew', gradleArgs, gradleOptions);
}

const variants = require('./myket-variants.cjs');
const destinationDir = path.join(root, 'releases');
const outputDir = path.join(root, 'android/app/build/outputs/apk/release');
const metadata = JSON.parse(fs.readFileSync(path.join(outputDir, 'output-metadata.json'), 'utf8'));
if (metadata.elements.length !== variants.length) throw new Error('Expected two ARM APKs.');
fs.mkdirSync(destinationDir, { recursive: true });
for (const { abi, code, filename } of variants) {
  const output = metadata.elements.find((element) =>
    element.filters.some((filter) => filter.filterType === 'ABI' && filter.value === abi),
  );
  if (!output || output.versionCode !== code) throw new Error(`Invalid output for ${abi}`);
  const destination = path.join(destinationDir, filename);
  fs.copyFileSync(path.join(outputDir, output.outputFile), destination);
  console.log(`Signed Myket APK: ${destination}`);
}
