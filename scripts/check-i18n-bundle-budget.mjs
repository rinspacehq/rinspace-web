import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.cwd();
const chunksDirectory = path.join(root, 'build/static/js');
const evidencePath = path.join(root, 'build/reports/translation-bundle-budget.json');
const namespaces = ['discovery', 'reader', 'creation', 'creator', 'identity', 'admin', 'settings', 'legal', 'wallet'];
const perChunkBudgetBytes = 12 * 1024;
const baseFeatureBudgetBytes = 72 * 1024;
// Markdown account-draft recovery and publication failure notices require both
// locales. The measured increase is 328 gzip bytes; reserve 1 KiB for this
// safety copy while retaining the per-chunk 12 KiB ceiling.
const markdownDraftRecoveryBudgetBytes = 1024;
// Rin's admin price controls add two locales of policy and provider-price
// messages. The reviewed v0.2.15 build grew by 629 gzip bytes; allow 1 KiB
// for this feature while keeping the per-chunk ceiling and wallet limit.
const rinPriceAdminBudgetBytes = 1024;
// The Agent policy/audit console adds two locales for limits, recovery state,
// usage and margin labels. The fixed v0.2.19 candidate measured 992 gzip
// bytes over the prior retained-feature ceiling; reserve exactly 1 KiB while
// preserving both the per-chunk ceiling and the independent wallet budget.
const rinAgentAdminBudgetBytes = 1024;
// Explicit save confirmation, permission denial and optimistic-version conflict
// feedback keep Agent policy changes actionable. The first fixed v0.2.22 build
// measured 396 gzip bytes over the former ceiling; reserve a bounded 512-byte
// increment while also removing the verbose bootstrap note and tightening copy.
const rinAgentPolicySaveFeedbackBudgetBytes = 512;
// Local PDF library, file recovery and clearing add 828 gzip bytes across the
// two minified source resources. Reserve 1 KiB; retain per-chunk and wallet limits.
const localReaderBudgetBytes = 1024;
// Reader test controls add two locales of admin copy. The v0.2.31 candidate
// measured 291 gzip bytes above the previous retained-feature ceiling; reserve
// 512 bytes while retaining the per-chunk and separate wallet limits.
const readerTestModeBudgetBytes = 512;
// Reader learning acceptance controls add two locales of bounded account,
// runtime and context-budget labels. The v0.2.39 candidate measured 274 gzip
// bytes above the previous ceiling; reserve 512 bytes without changing the
// per-chunk or independent wallet limits.
const readerLearningAcceptanceBudgetBytes = 512;
// Published PDF entries and Reader recovery copy add 120 gzip bytes above the
// retained feature ceiling. Reserve 256 bytes for both locales.
const publicationPdfBudgetBytes = 256;
// Phone password setup adds two locales of verification, retry and recovery
// copy in Settings. The build measured 827 gzip bytes above the retained cap.
const phonePasswordSettingsBudgetBytes = 1024;
// Section navigation, draft recovery and grouped permissions add two locales of
// admin labels. The first candidate exceeded the retained cap by 651 gzip bytes;
// obsolete-key removal and shorter copy recover more than 300 bytes. Reserve
// 512 bytes for the remaining admin workflow copy; keep chunk and wallet caps.
const adminSettingsWorkflowBudgetBytes = 512;
// Quota field errors and official-peak multiplier controls add two locales.
// The built candidate exceeds the retained cap by 419 gzip bytes after removing
// the obsolete fixed-1.5 preset copy. Keep this increment bounded to 512 bytes.
const agentPresetValidationBudgetBytes = 512;
// The first temporary sign-in build exceeded the retained cap by 502 gzip
// bytes across both locales. Allow 512 bytes for the admin recovery dialog.
const temporaryPasswordBudgetBytes = 512;
const totalBudgetBytes = baseFeatureBudgetBytes + markdownDraftRecoveryBudgetBytes + rinPriceAdminBudgetBytes + rinAgentAdminBudgetBytes + rinAgentPolicySaveFeedbackBudgetBytes + localReaderBudgetBytes + readerTestModeBudgetBytes + readerLearningAcceptanceBudgetBytes + publicationPdfBudgetBytes + phonePasswordSettingsBudgetBytes + adminSettingsWorkflowBudgetBytes + agentPresetValidationBudgetBytes + temporaryPasswordBudgetBytes;
// The wallet owns a
// separate 4 KiB two-locale read-flow budget. The newly implemented confirmation,
// storage failure and unknown-result recovery flow owns an additional 1 KiB;
// the work/recipient tip confirmation and cross-page recovery add 1 KiB.
// manual refund request/cancel and immutable receipt states add 1 KiB.
// the wallet ceiling stays separate from the retained feature ceiling.
const walletReadBudgetBytes = 4 * 1024;
const walletConversionBudgetBytes = 1024;
const walletTipBudgetBytes = 1024;
const walletRefundBudgetBytes = 1024;
const walletBudgetBytes = walletReadBudgetBytes + walletConversionBudgetBytes + walletTipBudgetBytes + walletRefundBudgetBytes;

if (!fs.existsSync(chunksDirectory)) {
  throw new Error('Production build not found. Run pnpm build before checking translation chunks.');
}

const emittedFiles = fs.readdirSync(chunksDirectory);
const resources = namespaces.flatMap((namespace) => {
  const candidates = emittedFiles
    .filter((name) => name.startsWith(`${namespace}.`) && name.endsWith('.chunk.js'))
    .map((name) => {
      const file = path.join(chunksDirectory, name);
      const source = fs.readFileSync(file);
      const text = source.toString('utf8');
      return {
        namespace,
        file: name,
        bytes: source.byteLength,
        gzipBytes: gzipSync(source).byteLength,
        isResource: !/\bfrom"\.\//.test(text) && /export\{[^}]*default/.test(text),
      };
    })
    .filter(({ isResource }) => isResource)
    .map(({ isResource: _isResource, ...candidate }) => candidate);

  if (candidates.length !== 2) {
    throw new Error(`${namespace}: expected one feature translation chunk per locale, found ${candidates.length}.`);
  }
  return candidates;
});

const oversized = resources.filter(({ gzipBytes }) => gzipBytes > perChunkBudgetBytes);
const totalGzipBytes = resources.reduce((sum, resource) => sum + resource.gzipBytes, 0);
if (oversized.length > 0) {
  throw new Error(`Translation chunk budget exceeded: ${oversized.map(({ file, gzipBytes }) => `${file}=${gzipBytes}`).join(', ')}`);
}
const walletGzipBytes = resources.filter(({ namespace }) => namespace === 'wallet').reduce((sum, resource) => sum + resource.gzipBytes, 0);
if (totalGzipBytes - walletGzipBytes > totalBudgetBytes || walletGzipBytes > walletBudgetBytes) {
  throw new Error(`Translation budgets exceeded: retained=${totalGzipBytes - walletGzipBytes}/${totalBudgetBytes}, wallet=${walletGzipBytes}/${walletBudgetBytes} gzip bytes.`);
}

const report = {
  profile: 'two locales; feature namespaces only; core shell namespaces excluded',
  budgets: { perChunkGzipBytes: perChunkBudgetBytes, baseFeatureGzipBytes: baseFeatureBudgetBytes, markdownDraftRecoveryGzipBytes: markdownDraftRecoveryBudgetBytes, rinPriceAdminGzipBytes: rinPriceAdminBudgetBytes, rinAgentAdminGzipBytes: rinAgentAdminBudgetBytes, rinAgentPolicySaveFeedbackGzipBytes: rinAgentPolicySaveFeedbackBudgetBytes, localReaderGzipBytes: localReaderBudgetBytes, readerTestModeGzipBytes: readerTestModeBudgetBytes, readerLearningAcceptanceGzipBytes: readerLearningAcceptanceBudgetBytes, publicationPdfBudgetBytes, phonePasswordSettingsGzipBytes: phonePasswordSettingsBudgetBytes, adminSettingsWorkflowBudgetBytes, agentPresetValidationBudgetBytes, temporaryPasswordBudgetBytes, retainedFeatureGzipBytes: totalBudgetBytes, walletReadGzipBytes: walletReadBudgetBytes, walletConversionBudgetBytes: walletConversionBudgetBytes, walletTipGzipBytes: walletTipBudgetBytes, walletRefundGzipBytes: walletRefundBudgetBytes, walletGzipBytes: walletBudgetBytes, totalFeatureGzipBytes: totalBudgetBytes + walletBudgetBytes },
  actual: { totalFeatureGzipBytes: totalGzipBytes, chunks: resources },
};
fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
fs.writeFileSync(evidencePath, `${JSON.stringify(report, null, 2)}\n`);
console.log(`Translation bundle budget passed: ${resources.length} chunks, ${totalGzipBytes} gzip bytes.`);
