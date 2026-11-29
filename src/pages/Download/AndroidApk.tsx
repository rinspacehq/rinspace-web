import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { androidMirror, androidReleases, selectAndroidRelease } from './androidRelease';

export default function AndroidApk() {
  const { t, i18n } = useTranslation('common');
  const [release, setRelease] = useState<ReturnType<typeof selectAndroidRelease> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const timeout = window.setTimeout(() => controller.abort(), 7000);
    void (async () => {
      try {
        const response = await fetch(`${androidMirror}/index.json`, {
          signal: controller.signal, credentials: 'omit', headers: { Accept: 'application/json' },
        });
        const next = response.ok ? selectAndroidRelease(await response.json()) : undefined;
        if (active) setRelease(next);
      } catch {
        if (active) setRelease(undefined);
      } finally {
        window.clearTimeout(timeout);
      }
    })();
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, []);

  const version = release?.preview ? t('download.androidPreview', { version: release.version }) : release?.version;
  const size = release ? new Intl.NumberFormat(i18n.resolvedLanguage, { maximumFractionDigits: 1 }).format(release.size / 1_000_000) : '';
  return (
    <div className="download-apk">
      {release ? <>
        <a className="rin-ui-button download-install-button download-apk-button" href={release.download}>
          {t('download.androidApk')}
        </a>
        <p className="download-install-status">
          {version} · {size} MB · {t('download.androidRequirements')}
        </p>
      </> : <p className="download-install-status" role="status">
        {release === null ? t('download.androidLoading') : t('download.androidUnavailable')}
      </p>}
      <a className="download-release-link" href={release?.details ?? androidReleases}
        target="_blank" rel="noreferrer">{t('download.androidGithub')}</a>
    </div>
  );
}
