import useOnyxState from '@hooks/useOnyxState';

import {getReportActionBefore, getSortedReportActions, isReportActionUnread} from '@libs/ReportActionsUtils';
import type {Ancestor} from '@libs/ReportUtils';
import {getAncestors, getParentReportChain} from '@libs/ReportUtils';

import ONYXKEYS from '@src/ONYXKEYS';
import type {Report, ReportAction, ReportActions} from '@src/types/onyx';

import type {OnyxCollection, OnyxEntry, OnyxStateView} from 'react-native-onyx';

type AncestorSource = {
    reports: NonNullable<OnyxCollection<Report>>;
    reportDrafts: NonNullable<OnyxCollection<Report>>;
    reportActions: NonNullable<OnyxCollection<ReportActions>>;
};

/**
 * Reads only the members of the ancestor chain (reports, drafts and report actions), so writes to unrelated reports and actions do not re-run the caller.
 */
function selectAncestorSource(state: OnyxStateView, report: OnyxEntry<Report>): AncestorSource {
    // The state view answers a member key with a single subscription, which is the same lookup getParentReportChain does on a collection.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-type-assertion -- the state view is indexed by the same full keys a collection is
    const lookup = state as unknown as OnyxCollection<Report>;
    const source: AncestorSource = {reports: {}, reportDrafts: {}, reportActions: {}};
    let isChainBroken = false;

    for (const {reportID, reportActionID, report: ancestorReport} of getParentReportChain(report, lookup, lookup)) {
        const reportKey = `${ONYXKEYS.COLLECTION.REPORT}${reportID}` as const;
        const ancestorReportFromCollection = state[reportKey];
        if (ancestorReportFromCollection) {
            source.reports[reportKey] = ancestorReportFromCollection;
        } else {
            const draftKey = `${ONYXKEYS.COLLECTION.REPORT_DRAFT}${reportID}` as const;
            source.reportDrafts[draftKey] = state[draftKey];
        }

        if (isChainBroken) {
            continue;
        }

        const reportActionsKey = `${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${reportID}` as const;
        const parentReportActions = state[reportActionsKey];
        const ancestorReportAction = parentReportActions?.[reportActionID];

        // getAncestors stops at the first missing action, so nothing above it is shown and none of it needs to re-render the caller.
        if (!ancestorReportAction) {
            isChainBroken = true;
            continue;
        }

        // A read ancestor never shows the new marker, so the action before it can't change anything and isn't worth sorting for.
        if (!isReportActionUnread(ancestorReportAction, ancestorReport.lastReadTime)) {
            source.reportActions[reportActionsKey] = {[reportActionID]: ancestorReportAction};
            continue;
        }

        // The new marker on an ancestor also depends on the action before it, so a change to that action has to re-render too.
        const {previousReportAction} = getReportActionBefore(getSortedReportActions(Object.values(parentReportActions ?? {})), reportActionID);
        source.reportActions[reportActionsKey] = previousReportAction
            ? {[previousReportAction.reportActionID]: previousReportAction, [reportActionID]: ancestorReportAction}
            : {[reportActionID]: ancestorReportAction};
    }
    return source;
}

/**
 * Fetches ancestor reports and their associated actions for a given report.
 *
 * @param report - The report for which to fetch ancestor reports and actions.
 * @param shouldExcludeAncestor - Callback to determine if an ancestor should be excluded.
 * @returns An array of ancestor reports and their associated actions.
 */

function useAncestors(report: OnyxEntry<Report>, shouldExcludeAncestorReportActionCallback: (reportAction: ReportAction, isFirstAncestor: boolean) => boolean = () => false): Ancestor[] {
    const ancestorSource = useOnyxState((state) => selectAncestorSource(state, report));
    return getAncestors(report, ancestorSource.reports, ancestorSource.reportDrafts, ancestorSource.reportActions, shouldExcludeAncestorReportActionCallback);
}

export default useAncestors;
