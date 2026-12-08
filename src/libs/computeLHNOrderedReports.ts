import type {LocaleContextProps} from '@components/LocaleContextProvider';

import type {ReportsToDisplayInLHN} from '@hooks/useSidebarOrderedReports';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type * as OnyxTypes from '@src/types/onyx';
import type {GuideAccountIDsDerivedValue} from '@src/types/onyx/DerivedValues';
import type PriorityMode from '@src/types/onyx/PriorityMode';
import arraysEqual from '@src/utils/arraysEqual';

import type {OnyxCollection, OnyxEntry} from 'react-native-onyx';

import type {LHNOrderState} from './SidebarUtils';
import type {BrickRoad} from './WorkspacesSettingsUtils';

import getCollectionDelta from './getCollectionDelta';
import getReportAttributesUpdates from './getReportAttributesUpdates';
import SidebarUtils from './SidebarUtils';
import {getChatTabBrickRoad} from './WorkspacesSettingsUtils';

type LHNOrderedReportsParams = {
    currentReportID: string | undefined;
    isDefaultRoomsBetaEnabled: boolean;
    isBillPayBetaEnabled: boolean;
    isOffline: boolean;
    currentUserLogin: string;
    currentUserAccountID: number;
    localeCompare: LocaleContextProps['localeCompare'];
    cacheVersion: number;
};

type LHNOrderedReportsInputs = LHNOrderedReportsParams & {
    reports: OnyxCollection<OnyxTypes.Report>;
    policies: OnyxCollection<OnyxTypes.Policy>;
    transactions: OnyxCollection<OnyxTypes.Transaction>;
    transactionViolations: OnyxCollection<OnyxTypes.TransactionViolations>;
    reportNameValuePairs: OnyxCollection<OnyxTypes.ReportNameValuePairs>;
    reportsDrafts: OnyxCollection<string>;
    reportAttributes: OnyxTypes.ReportAttributesDerivedValue['reports'] | undefined;
    guideAccountIDs: GuideAccountIDsDerivedValue | undefined;
    priorityMode: OnyxEntry<PriorityMode>;
    conciergeReportID: string | undefined;
    authTokenType: OnyxEntry<OnyxTypes.Session['authTokenType']>;
};

type LHNOrderedReports = {
    reportsToDisplay: ReportsToDisplayInLHN;
    orderedReportIDs: string[];
    chatTabBrickRoad: BrickRoad;
};

type LHNOrderedReportsCache = {
    inputs: LHNOrderedReportsInputs;
    order: LHNOrderState;
    reportKeysByPolicyID: Map<string, Set<string>>;
    archivedReportIDList: string[];
    archivedReportIDs: Set<string>;
    hasDraftByReportID: Record<string, boolean>;
    lhnReportAttributes: LHNOrderedReportsInputs['reportAttributes'];
    session: OnyxEntry<OnyxTypes.Session>;
    output: LHNOrderedReports;
};

type LHNOrderedReportsCacheHolder = {current: LHNOrderedReportsCache | undefined};

const FULL_REBUILD_INPUTS = ['priorityMode', 'localeCompare', 'cacheVersion'] as const satisfies ReadonlyArray<keyof LHNOrderedReportsInputs>;

const RECHECK_ALL_INPUTS = [
    'isDefaultRoomsBetaEnabled',
    'isBillPayBetaEnabled',
    'isOffline',
    'conciergeReportID',
    'currentUserLogin',
    'currentUserAccountID',
    'authTokenType',
] as const satisfies ReadonlyArray<keyof LHNOrderedReportsInputs>;

const ALL_INPUTS = [
    ...FULL_REBUILD_INPUTS,
    ...RECHECK_ALL_INPUTS,
    'reports',
    'policies',
    'transactions',
    'transactionViolations',
    'reportNameValuePairs',
    'reportsDrafts',
    'reportAttributes',
    'currentReportID',
    'guideAccountIDs',
] as const satisfies ReadonlyArray<keyof LHNOrderedReportsInputs>;

function getArchivedReportIDList(reportNameValuePairs: OnyxCollection<OnyxTypes.ReportNameValuePairs>): string[] {
    const archivedReportIDList: string[] = [];
    for (const [key, reportNameValuePair] of Object.entries(reportNameValuePairs ?? {})) {
        if (!reportNameValuePair?.private_isArchived) {
            continue;
        }
        archivedReportIDList.push(key.slice(ONYXKEYS.COLLECTION.REPORT_NAME_VALUE_PAIRS.length));
    }
    return archivedReportIDList.sort();
}

function getHasDraftByReportID(reportsDrafts: OnyxCollection<string>): Record<string, boolean> {
    const result: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(reportsDrafts ?? {})) {
        if (value) {
            result[key.replace(ONYXKEYS.COLLECTION.REPORT_DRAFT_COMMENT, '')] = true;
        }
    }
    return result;
}

function getReportKeysByPolicyID(reports: OnyxCollection<OnyxTypes.Report>): Map<string, Set<string>> {
    const result = new Map<string, Set<string>>();
    for (const [reportKey, report] of Object.entries(reports ?? {})) {
        const policyID = report?.policyID;
        if (!policyID) {
            continue;
        }
        const reportKeys = result.get(policyID) ?? new Set<string>();
        reportKeys.add(reportKey);
        result.set(policyID, reportKeys);
    }
    return result;
}

function toReportID(reportKey: string): string {
    return reportKey.replace(ONYXKEYS.COLLECTION.REPORT, '');
}

function toReportKey(reportID: string | undefined): string {
    return `${ONYXKEYS.COLLECTION.REPORT}${reportID}`;
}

function getSession(authTokenType: LHNOrderedReportsInputs['authTokenType']): OnyxEntry<OnyxTypes.Session> {
    return authTokenType ? {authTokenType} : undefined;
}

function getDisplayParams(inputs: LHNOrderedReportsInputs, session: OnyxEntry<OnyxTypes.Session>, reportAttributes: LHNOrderedReportsInputs['reportAttributes']) {
    return {
        currentReportId: inputs.currentReportID,
        reports: inputs.reports,
        policies: inputs.policies,
        isDefaultRoomsBetaEnabled: inputs.isDefaultRoomsBetaEnabled,
        isBillPayBetaEnabled: inputs.isBillPayBetaEnabled,
        draftComments: inputs.reportsDrafts,
        transactionViolations: inputs.transactionViolations,
        transactions: inputs.transactions,
        isOffline: inputs.isOffline,
        currentUserLogin: inputs.currentUserLogin,
        currentUserAccountID: inputs.currentUserAccountID,
        reportNameValuePairs: inputs.reportNameValuePairs,
        reportAttributes,
        conciergeReportID: inputs.conciergeReportID,
        guideAccountIDs: inputs.guideAccountIDs,
        session,
    };
}

function buildFromScratch(inputs: LHNOrderedReportsInputs): LHNOrderedReportsCache {
    const session = getSession(inputs.authTokenType);
    const reportsToDisplay = SidebarUtils.getReportsToDisplayInLHN({...getDisplayParams(inputs, session, inputs.reportAttributes), priorityMode: inputs.priorityMode});
    const hasDraftByReportID = getHasDraftByReportID(inputs.reportsDrafts);
    const archivedReportIDList = getArchivedReportIDList(inputs.reportNameValuePairs);
    const archivedReportIDs = new Set(archivedReportIDList);
    const order = SidebarUtils.buildLHNOrder(reportsToDisplay, inputs.priorityMode, inputs.localeCompare, hasDraftByReportID, archivedReportIDs, inputs.reportAttributes);
    return {
        inputs,
        order,
        reportKeysByPolicyID: getReportKeysByPolicyID(inputs.reports),
        archivedReportIDList,
        archivedReportIDs,
        hasDraftByReportID,
        lhnReportAttributes: inputs.reportAttributes,
        session,
        output: {
            reportsToDisplay,
            orderedReportIDs: order.orderedReportIDs,
            chatTabBrickRoad: getChatTabBrickRoad(order.orderedReportIDs, inputs.reportAttributes),
        },
    };
}

function updateReportKeysByPolicyID(
    reportKeysByPolicyID: Map<string, Set<string>>,
    previousReports: OnyxCollection<OnyxTypes.Report>,
    reports: OnyxCollection<OnyxTypes.Report>,
): Map<string, Set<string>> {
    const delta = getCollectionDelta(reports, previousReports);
    if (!delta) {
        return reportKeysByPolicyID;
    }
    let result: Map<string, Set<string>> | undefined;
    for (const reportKey of Object.keys(delta)) {
        const previousPolicyID = previousReports?.[reportKey]?.policyID;
        const policyID = reports?.[reportKey]?.policyID;
        if (previousPolicyID === policyID) {
            continue;
        }
        result ??= new Map(reportKeysByPolicyID);
        if (previousPolicyID) {
            const reportKeys = new Set(result.get(previousPolicyID));
            reportKeys.delete(reportKey);
            result.set(previousPolicyID, reportKeys);
        }
        if (policyID) {
            const reportKeys = new Set(result.get(policyID));
            reportKeys.add(reportKey);
            result.set(policyID, reportKeys);
        }
    }
    return result ?? reportKeysByPolicyID;
}

function getOneTransactionThreadUpdates(
    reportAttributesUpdates: string[] | undefined,
    previousReportAttributes: LHNOrderedReportsInputs['reportAttributes'],
    reportAttributes: LHNOrderedReportsInputs['reportAttributes'],
): string[] {
    const threadReportIDs = new Set<string>();
    for (const reportID of reportAttributesUpdates ?? []) {
        const previousThreadReportID = previousReportAttributes?.[reportID]?.oneTransactionThreadReportID;
        const threadReportID = reportAttributes?.[reportID]?.oneTransactionThreadReportID;
        if (previousThreadReportID === threadReportID) {
            continue;
        }
        for (const changedThreadReportID of [previousThreadReportID, threadReportID]) {
            if (changedThreadReportID) {
                threadReportIDs.add(changedThreadReportID);
            }
        }
    }
    return Array.from(threadReportIDs);
}

function getUpdatedReportKeys(
    cache: LHNOrderedReportsCache,
    inputs: LHNOrderedReportsInputs,
    reportAttributesUpdates: string[] | undefined,
    lhnReportAttributes: LHNOrderedReportsInputs['reportAttributes'],
): Set<string> {
    const previous = cache.inputs;
    const reportKeys = new Set<string>();

    // These decide whether and how every report shows, so recheck all of them
    if (RECHECK_ALL_INPUTS.some((input) => previous[input] !== inputs[input])) {
        for (const reportKey of Object.keys(inputs.reports ?? {})) {
            reportKeys.add(reportKey);
        }
    }
    for (const reportKey of Object.keys(getCollectionDelta(inputs.reports, previous.reports) ?? {})) {
        reportKeys.add(reportKey);
    }
    for (const key of Object.keys(getCollectionDelta(inputs.reportNameValuePairs, previous.reportNameValuePairs) ?? {})) {
        reportKeys.add(key.replace(ONYXKEYS.COLLECTION.REPORT_NAME_VALUE_PAIRS, ONYXKEYS.COLLECTION.REPORT));
    }
    for (const key of Object.keys(getCollectionDelta(inputs.reportsDrafts, previous.reportsDrafts) ?? {})) {
        reportKeys.add(key.replace(ONYXKEYS.COLLECTION.REPORT_DRAFT_COMMENT, ONYXKEYS.COLLECTION.REPORT));
    }
    for (const reportID of reportAttributesUpdates ?? []) {
        reportKeys.add(toReportKey(reportID));
    }
    for (const transactionKey of Object.keys(getCollectionDelta(inputs.transactions, previous.transactions) ?? {})) {
        reportKeys.add(toReportKey(inputs.transactions?.[transactionKey]?.reportID));
        const previousReportID = previous.transactions?.[transactionKey]?.reportID;
        if (previousReportID) {
            reportKeys.add(toReportKey(previousReportID));
        }
    }
    for (const violationKey of Object.keys(getCollectionDelta(inputs.transactionViolations, previous.transactionViolations) ?? {})) {
        const transactionKey = violationKey.replace(ONYXKEYS.COLLECTION.TRANSACTION_VIOLATIONS, ONYXKEYS.COLLECTION.TRANSACTION);
        reportKeys.add(toReportKey(inputs.transactions?.[transactionKey]?.reportID));
    }
    for (const policyKey of Object.keys(getCollectionDelta(inputs.policies, previous.policies) ?? {})) {
        for (const reportKey of cache.reportKeysByPolicyID.get(policyKey.replace(ONYXKEYS.COLLECTION.POLICY, '')) ?? []) {
            reportKeys.add(reportKey);
        }
    }
    if (previous.guideAccountIDs !== undefined && previous.guideAccountIDs !== inputs.guideAccountIDs) {
        for (const reportKey of Object.keys(inputs.reports ?? {})) {
            reportKeys.add(reportKey);
        }
    }
    if (previous.currentReportID !== inputs.currentReportID) {
        for (const reportID of [previous.currentReportID, inputs.currentReportID]) {
            const reportKey = toReportKey(reportID);
            reportKeys.add(reportKey);
            const parentReportID = inputs.reports?.[reportKey]?.parentReportID;
            if (parentReportID) {
                reportKeys.add(toReportKey(parentReportID));
            }
        }
    }

    for (const key of Array.from(reportKeys)) {
        const parentReportID = inputs.reports?.[key]?.parentReportID;
        if (!parentReportID || lhnReportAttributes?.[parentReportID]?.oneTransactionThreadReportID !== inputs.reports?.[key]?.reportID) {
            continue;
        }
        reportKeys.add(toReportKey(parentReportID));
    }

    for (const threadReportID of getOneTransactionThreadUpdates(reportAttributesUpdates, previous.reportAttributes, inputs.reportAttributes)) {
        reportKeys.add(toReportKey(threadReportID));
    }

    for (const key of Array.from(reportKeys)) {
        const chatReportID = inputs.reports?.[key]?.chatReportID;
        if (!chatReportID) {
            continue;
        }
        reportKeys.add(toReportKey(chatReportID));
    }

    return reportKeys;
}

function updateIncrementally(cache: LHNOrderedReportsCache, inputs: LHNOrderedReportsInputs): LHNOrderedReportsCache {
    const previous = cache.inputs;
    const reportAttributesUpdates = getReportAttributesUpdates(inputs.reportAttributes, previous.reportAttributes);
    const hasReportAttributesContentChanged = reportAttributesUpdates !== undefined || inputs.reportAttributes === undefined || cache.lhnReportAttributes === undefined;
    const lhnReportAttributes = hasReportAttributesContentChanged ? inputs.reportAttributes : cache.lhnReportAttributes;

    const session = previous.authTokenType === inputs.authTokenType ? cache.session : getSession(inputs.authTokenType);
    const updatedReportKeys = getUpdatedReportKeys(cache, inputs, reportAttributesUpdates, lhnReportAttributes);
    const reportKeysByPolicyID = updateReportKeysByPolicyID(cache.reportKeysByPolicyID, previous.reports, inputs.reports);

    if (updatedReportKeys.size === 0) {
        return {...cache, inputs, reportKeysByPolicyID, lhnReportAttributes, session};
    }

    let archivedReportIDList = cache.archivedReportIDList;
    let archivedReportIDs = cache.archivedReportIDs;
    if (inputs.reportNameValuePairs !== previous.reportNameValuePairs) {
        const nextArchivedReportIDList = getArchivedReportIDList(inputs.reportNameValuePairs);
        if (!arraysEqual(nextArchivedReportIDList, archivedReportIDList)) {
            archivedReportIDList = nextArchivedReportIDList;
            archivedReportIDs = new Set(nextArchivedReportIDList);
        }
    }

    const previousOutput = cache.output;
    const reportsToDisplay = SidebarUtils.updateReportsToDisplayInLHN({
        ...getDisplayParams(inputs, session, lhnReportAttributes),
        displayedReports: previousOutput.reportsToDisplay,
        updatedReportsKeys: [...updatedReportKeys],
        isInFocusMode: inputs.priorityMode === CONST.PRIORITY_MODE.GSD,
    });

    let hasDraftByReportID = cache.hasDraftByReportID;
    const draftsDelta = getCollectionDelta(inputs.reportsDrafts, previous.reportsDrafts);
    if (draftsDelta) {
        const next = {...hasDraftByReportID};
        let hasChanged = false;
        for (const [draftKey, draft] of Object.entries(draftsDelta)) {
            const reportID = draftKey.replace(ONYXKEYS.COLLECTION.REPORT_DRAFT_COMMENT, '');
            if (!!draft === !!next[reportID]) {
                continue;
            }
            hasChanged = true;
            if (draft) {
                next[reportID] = true;
            } else {
                delete next[reportID];
            }
        }
        hasDraftByReportID = hasChanged ? next : hasDraftByReportID;
    }

    const order = SidebarUtils.updateLHNOrder(
        cache.order,
        [...updatedReportKeys].map(toReportID),
        reportsToDisplay,
        inputs.priorityMode,
        inputs.localeCompare,
        hasDraftByReportID,
        archivedReportIDs,
        lhnReportAttributes,
    );

    const orderedReportIDs = order.orderedReportIDs;
    const chatTabBrickRoad =
        orderedReportIDs === previousOutput.orderedReportIDs && lhnReportAttributes === cache.lhnReportAttributes
            ? previousOutput.chatTabBrickRoad
            : getChatTabBrickRoad(orderedReportIDs, lhnReportAttributes);

    const hasOutputChanged =
        reportsToDisplay !== previousOutput.reportsToDisplay || orderedReportIDs !== previousOutput.orderedReportIDs || chatTabBrickRoad !== previousOutput.chatTabBrickRoad;

    return {
        inputs,
        order,
        reportKeysByPolicyID,
        archivedReportIDList,
        archivedReportIDs,
        hasDraftByReportID,
        lhnReportAttributes,
        session,
        output: hasOutputChanged ? {reportsToDisplay, orderedReportIDs, chatTabBrickRoad} : previousOutput,
    };
}

/**
 * Keeps the LHN display set and order up to date by re-evaluating only the reports touched since the last computation,
 * and returns the same object when nothing visible changed so the provider and its consumers skip re-rendering.
 */
function computeLHNOrderedReports(holder: LHNOrderedReportsCacheHolder, inputs: LHNOrderedReportsInputs): LHNOrderedReports {
    const cache = holder.current;
    if (cache && ALL_INPUTS.every((input) => cache.inputs[input] === inputs[input])) {
        return cache.output;
    }
    const isFullRebuild = !cache || Object.keys(cache.output.reportsToDisplay).length === 0 || FULL_REBUILD_INPUTS.some((input) => cache.inputs[input] !== inputs[input]);
    const nextCache = isFullRebuild ? buildFromScratch(inputs) : updateIncrementally(cache, inputs);
    // The holder is the per-hook-instance cache slot, written here so the output stays referentially stable between runs
    // eslint-disable-next-line no-param-reassign
    holder.current = nextCache;
    return nextCache.output;
}

export default computeLHNOrderedReports;
export type {LHNOrderedReports, LHNOrderedReportsCacheHolder, LHNOrderedReportsInputs, LHNOrderedReportsParams};
