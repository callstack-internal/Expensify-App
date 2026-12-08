import computeLHNOrderedReports from '@libs/computeLHNOrderedReports';
import type {LHNOrderedReports, LHNOrderedReportsCacheHolder, LHNOrderedReportsInputs, LHNOrderedReportsParams} from '@libs/computeLHNOrderedReports';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';

import type {OnyxStateView} from 'react-native-onyx';

import {useRef} from 'react';

import useOnyxState from './useOnyxState';

function readInputs(state: OnyxStateView, params: LHNOrderedReportsParams): LHNOrderedReportsInputs {
    return {
        ...params,
        reports: state[ONYXKEYS.COLLECTION.REPORT],
        policies: state[ONYXKEYS.COLLECTION.POLICY],
        transactions: state[ONYXKEYS.COLLECTION.TRANSACTION],
        transactionViolations: state[ONYXKEYS.COLLECTION.TRANSACTION_VIOLATIONS],
        reportNameValuePairs: state[ONYXKEYS.COLLECTION.REPORT_NAME_VALUE_PAIRS],
        reportsDrafts: state[ONYXKEYS.COLLECTION.REPORT_DRAFT_COMMENT],
        reportAttributes: state[ONYXKEYS.DERIVED.REPORT_ATTRIBUTES]?.reports,
        guideAccountIDs: state[ONYXKEYS.DERIVED.GUIDE_ACCOUNT_IDS],
        priorityMode: state[ONYXKEYS.NVP_PRIORITY_MODE] ?? CONST.PRIORITY_MODE.DEFAULT,
        conciergeReportID: state[ONYXKEYS.CONCIERGE_REPORT_ID],
        authTokenType: state[ONYXKEYS.SESSION]?.authTokenType,
    };
}

function useLHNOrderedReports(params: LHNOrderedReportsParams): LHNOrderedReports {
    const cacheRef = useRef<LHNOrderedReportsCacheHolder['current']>(undefined);

    return useOnyxState((state) => computeLHNOrderedReports(cacheRef, readInputs(state, params)), {selectorEquality: Object.is});
}

export default useLHNOrderedReports;
