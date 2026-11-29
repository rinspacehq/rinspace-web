export const androidMirror = '/download/android';
export const androidReleases = 'https://github.com/rinspacehq/rinspace-app/releases';
const signer = '3bab2ee7dc1d11c28c004434cae4d457ab52dcbfff0e63bf1fce4f9f433de726';

type AndroidRelease = {
  version: string;
  versionCode: number;
  preview: boolean;
  size: number;
  download: string;
  details: string;
};

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

export function selectAndroidRelease(index: unknown): AndroidRelease | undefined {
  if (!record(index) || index.schemaVersion !== 1 || !Array.isArray(index.releases) ||
    index.releases.length < 1 || index.releases.length > 12) return;
  const releases: AndroidRelease[] = [];
  for (const item of index.releases) {
    if (!record(item) || item.packageName !== 'com.rinspace.app' || typeof item.tag !== 'string' ||
      typeof item.prerelease !== 'boolean' || item.signingCertificateSha256 !== signer ||
      typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256) ||
      typeof item.source !== 'string' || !/^[a-f0-9]{40}$/.test(item.source) ||
      typeof item.versionCode !== 'number' || !Number.isSafeInteger(item.versionCode) ||
      item.versionCode < 1 || item.versionCode > 2_100_000_000 ||
      typeof item.size !== 'number' || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > 300 * 1024 * 1024) return;
    const [, version, preview] = /^v(\d{1,5}\.\d{1,5}\.\d{1,5})(-preview\.[1-9]\d*)?$/.exec(item.tag) ?? [];
    if (!version || version !== item.version || Boolean(preview) !== item.prerelease || item.asset !== `rinspace-app-${version}.apk`) return;
    releases.push({
      version, versionCode: item.versionCode, preview: item.prerelease, size: item.size,
      download: `${androidMirror}/releases/${item.tag}/${item.asset}`,
      details: `${androidReleases}/tag/${item.tag}`,
    });
  }

  const ordered = releases.sort((left, right) => right.versionCode - left.versionCode);
  return ordered.find(release => !release.preview) ?? ordered[0];
}
