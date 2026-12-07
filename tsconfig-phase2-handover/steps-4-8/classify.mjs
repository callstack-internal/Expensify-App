// Classify every native-program error at step 3 into the plan's steps. Output: classification.tsv + summary.
import fs from 'fs';
import path from 'path';
const OUT = import.meta.dirname;
const reach = JSON.parse(fs.readFileSync(`${OUT}/native-reach.json`, 'utf8')).files;
const ft = new Map(fs.readFileSync(`${OUT}/filetable.tsv`, 'utf8').trim().split('\n').map((l) => { const [f, n, r, loc, sib] = l.split('\t'); return [f, {n: +n, r, loc: +loc, sib: sib ?? ''}]; }));
const manual = fs.existsSync(`${OUT}/manual-overrides.tsv`) ? fs.readFileSync(`${OUT}/manual-overrides.tsv`, 'utf8').trim().split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t')) : [];

// Modules named in the issue files (R4 = step 7, R5 = step 8), matched on the path.
const R4 = ['useCopySelectionEvent', 'hadTabNavigation', 'moveContextMenuFocusWithArrowKey', 'useListKeyboardNav', 'retryDynamicImport', 'isHTMLElement', 'isInputAutoFilled', 'DragAndDropUtils', 'isEnterWhileComposition', 'PopoverAnchorTooltip', 'useSyncFocusImplementation', 'useShouldShowEnableNotificationsBanner', 'clearWorkboxRecoveryCaches', 'useMFACancelOnEscape', 'CacheAPI', 'DomUtils', 'useSingleExecution', 'PDFView', 'addUtilsToWindow'];
const R5 = ['BaseVideoPlayer', 'useAutoFocusInput', 'ReanimatedModal', 'VideoPlayerPreview', 'useAbsentPageSpan', 'SignInPageLayout', 'FileUtils', 'DialogLabelContext', 'withViewportOffsetTop', 'MarketingAttribution', 'DateUtils', 'DynamicContactMethodDetailsPage', 'components/Button/', 'BaseMiniContextMenuItem', 'SelectionButton', 'AutoCompleteSuggestions', 'cropOrRotateImage', 'Base64URL', 'useHandleNativeVideoControls', 'PlaceholderIcon', 'ReportActionItemImages', 'CONFIG.ts', 'useMarkdownStyle'];
const named = (f, list) => list.find((n) => f.includes(n));

const DOM_EVENT = /on type '\(?(KeyboardEvent \| TextInputKeyPressEvent\) & Record<"key", unknown>|MouseEvent \| NativeTouchEvent|KeyboardEvent|DragEvent|FocusEvent|ClipboardEvent|TouchEvent|MouseEvent|PointerEvent|Event|WheelEvent|UIEvent|KeyboardEvent \| TextInputKeyPressEvent|GestureResponderEvent \| MouseEvent|MouseEvent \| GestureResponderEvent)[<']/;
const DOM_TYPE_NAME = /Cannot find name '(DataTransferItem|DataTransferItemList|DataTransfer|ErrorEvent|GeolocationCoordinates|ClipboardItems?|HTMLOrSVGElement|AuthenticatorTransport|PublicKeyCredential\w*|Authenticator\w+|COSEAlgorithmIdentifier|UserVerificationRequirement|ParentNode|FileSystem\w*|EventListenerOrEventListenerObject|AddEventListenerOptions|IntersectionObserver\w*|ScrollBehavior|ScrollToOptions|BlobPart|MediaStream\w*|PermissionName|DOMRect\w*|CSSStyleDeclaration|NodeListOf|PermissionState)'/;
const STEP5 = /BaseTextInputRef|on type 'HTMLDivElement \| TextInput \| View'|GestureResponderEvent \| KeyboardEvent|KeyboardEvent \| GestureResponderEvent|on type '(HTMLDivElement|HTMLElement|HTMLFormElement)( \| Text)? \| View'|on type 'View \| (HTMLDivElement|HTMLElement)'|PressableRef/;
const DOM_GLOBAL = /Cannot find name '(document|window|Node|sessionStorage|localStorage|caches|ResizeObserver|MutationObserver|PerformanceObserver|IntersectionObserver|createImageBitmap|getComputedStyle|requestAnimationFrame|matchMedia|history|location|Image|FileReader|DOMParser|CustomEvent|Event|self|HTMLCanvasElement|OffscreenCanvas|Audio|indexedDB|CSS|ServiceWorker\w*|Notification|XMLSerializer|Range|Selection)'|only refers to a type, but is being used as a value|TS2812|on type 'Window & typeof globalThis'|on type '<winlong>'|on type '\{ readonly product: "ReactNative"; \}'|on type '(HTML\w+|Element|EventTarget|Text|Node|EventTarget & Element)'|Try changing the 'lib' compiler option/;

function ruleFor(f, e) {
    const m = `${e.code}: ${e.msg}`;
    if (STEP5.test(m)) return ['step5', 'input ref / Pressable event+ref type'];
    if (['TS2554', 'TS2614'].includes(e.code) || /IntrinsicAttributes/.test(m)) return ['step4', 'platform signature / export mismatch'];
    if (DOM_EVENT.test(m) || DOM_TYPE_NAME.test(m)) return ['step6', 'DOM type in shared type position'];
    if (DOM_GLOBAL.test(m.replace(/'(Window & )?typeof globalThis[^']*'/, "'<winlong>'"))) return ['dom-runtime', 'DOM global / DOM element member'];
    return [null, ''];
}

const rows = [];
for (const l of fs.readFileSync(`${OUT}/step3-native.txt`, 'utf8').split('\n')) {
    const m = /^(.+?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(l);
    if (m) rows.push({f: m[1], line: +m[2], code: m[4], msg: m[5]});
}
// pass 1: per-error rule
for (const r of rows) [r.bucket, r.why] = ruleFor(r.f, r);
// pass 2: file-level placement
const byFile = new Map();
for (const r of rows) { if (!byFile.has(r.f)) byFile.set(r.f, []); byFile.get(r.f).push(r); }
for (const [f, list] of byFile) {
    const t = ft.get(f);
    const isPlatformFile = /\.(native|ios|android)\.[jt]sx?$/.test(f);
    const isTypeFile = /(^|\/)types?\.ts$|Types\.ts$|\.d\.ts$|src\/types\//.test(f);
    const unreachable = t.r === '--';
    const hasNativeSibling = /\.native\.|\.ios\.[jt]sx?,\.android|\.android\.[jt]sx?,\.ios/.test(t.sib) || (t.sib.includes('.ios') && t.sib.includes('.android'));
    const hasWebSibling = t.sib.includes('.web');
    let fileBucket = null, fileWhy = '';
    if (!isPlatformFile && !isTypeFile && unreachable && hasNativeSibling) { fileBucket = 'renamed'; fileWhy = 'bare file with a native sibling, not reachable from index.js on native'; }
    else if (!isPlatformFile && !isTypeFile && unreachable && hasWebSibling) { fileBucket = 'renamed'; fileWhy = 'bare fallback next to a .web file, unreachable on native (known step 3 exclusion)'; }
    else if (!isPlatformFile && !isTypeFile && unreachable) { fileBucket = 'renamed'; fileWhy = 'web-only helper: no native-resolved runtime importer'; }
    for (const r of list) {
        if (fileBucket) { r.bucket = fileBucket; r.why = fileWhy; continue; }
        if (r.bucket === 'dom-runtime') {
            const n7 = named(f, R4), n8 = named(f, R5);
            if (n7) { r.bucket = 'step7'; r.why = `web-only module used by shared code (issue names ${n7})`; r.named = 'yes'; }
            else if (n8) { r.bucket = 'step8'; r.why = `inline DOM branch in shared file (issue names ${n8})`; r.named = 'yes'; }
            else {
                const dom = list.filter((x) => x.bucket === 'dom-runtime' || x.bucket === 'step7' || x.bucket === 'step8').length;
                const small = t.loc <= 150 && dom / t.loc >= 0.04 && /^src\/(libs|hooks|utils)\//.test(f);
                r.bucket = small ? 'step7' : 'step8';
                r.why = small ? 'small DOM-only module reachable on native (not named in the issue)' : 'DOM use inside a larger shared file (not named in the issue)';
                r.named = 'no';
            }
        }
    }
    // pass 3: follow-on errors (implicit any, possibly null, unknown) inherit the file's dominant bucket
    const counts = {};
    for (const r of list) if (r.bucket) counts[r.bucket] = (counts[r.bucket] ?? 0) + 1;
    const dominant = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    for (const r of list) if (!r.bucket && dominant && ['TS7006', 'TS7031', 'TS18047', 'TS18046', 'TS18048', 'TS18049'].includes(r.code)) { r.bucket = dominant; r.why = `follow-on (${r.code}) of the file's ${dominant} errors`; r.follow = 'yes'; }
}
// manual overrides: file <tab> line-or-* <tab> bucket <tab> why
for (const [f, line, bucket, why] of manual) for (const r of rows) if (r.f === f && (line === '*' || +line === r.line)) { r.bucket = bucket; r.why = `[hand] ${why}`; r.hand = 'yes'; }
for (const r of rows) if (!r.bucket) { r.bucket = 'UNCLASSIFIED'; }
fs.writeFileSync(`${OUT}/classification.tsv`, ['bucket\tfile\tline\tcode\tnamed_in_issue\thand\treach(ios,android)\twhy\tmessage', ...rows.map((r) => [r.bucket, r.f, r.line, r.code, r.named ?? '', r.hand ?? '', ft.get(r.f).r, r.why, r.msg.slice(0, 200)].join('\t'))].join('\n') + '\n');
const sum = {};
for (const r of rows) { sum[r.bucket] ??= {errors: 0, files: new Set(), named: 0, hand: 0}; sum[r.bucket].errors++; sum[r.bucket].files.add(r.f); if (r.named === 'yes') sum[r.bucket].named++; if (r.hand) sum[r.bucket].hand++; }
console.log('bucket\terrors\tfiles(with >=1 error in bucket)\tnamed_in_issue\thand');
for (const [b, s] of Object.entries(sum).sort()) console.log(`${b}\t${s.errors}\t${s.files.size}\t${s.named}\t${s.hand}`);
console.log('total', rows.length, 'files', byFile.size);
if (process.argv.includes('--unclassified')) for (const r of rows.filter((r) => r.bucket === 'UNCLASSIFIED')) console.log(`${r.f}(${r.line}) [${ft.get(r.f).r}] ${r.code}: ${r.msg.slice(0, 210)}`);
