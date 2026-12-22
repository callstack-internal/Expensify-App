/**
 * Declares the reverse lookups Onyx maintains over its collections, see `ONYXKEYS.INDEXES`. The Jest mock of Onyx loads
 * this file, so it must not import anything that connects to Onyx.
 */
import ONYXKEYS from '@src/ONYXKEYS';
import type {Transaction} from '@src/types/onyx';

import type {IndexConfigs} from 'react-native-onyx';

function getFilingReportID(transaction: Transaction | null | undefined): string | undefined {
    // A reject the server refused leaves a stale local copy behind. It stays on the original report so the user can
    // see the error and dismiss it.
    return transaction?.rejectFailedFromReportID ?? transaction?.reportID;
}

const ONYX_INDEXES = {
    [ONYXKEYS.INDEXES.TRANSACTION_IDS_BY_FILING_REPORT_ID]: {
        sourceCollection: ONYXKEYS.COLLECTION.TRANSACTION,
        getGroupKey: getFilingReportID,
    },
} satisfies IndexConfigs;

export default ONYX_INDEXES;
export {getFilingReportID};
