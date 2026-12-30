const app = require('../app.json').expo;
const arm64Code = app.android.versionCode;
if (!Number.isSafeInteger(arm64Code) || arm64Code < 2)
  throw new Error('Invalid ARM64 version code');

module.exports = [
  { abi: 'armeabi-v7a', code: arm64Code - 1 },
  { abi: 'arm64-v8a', code: arm64Code },
].map(({ abi, code }) => ({
  abi,
  code,
  filename: `lerona-${app.version}-${code}-${abi}-myket.apk`,
}));
