import {render, screen} from '@testing-library/react-native';

import {setHasRadio} from '@libs/NetworkState';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {ReportCollectionDataSet} from '@src/types/onyx/Report';

import Onyx from 'react-native-onyx';
import {measureAsyncFunction, measureRenders} from 'reassure';

import * as LHNTestUtils from '../utils/LHNTestUtils';
import * as TestHelper from '../utils/TestHelper';
import waitForBatchedUpdates from '../utils/waitForBatchedUpdates';
import wrapOnyxWithWaitForBatchedUpdates from '../utils/wrapOnyxWithWaitForBatchedUpdates';

jest.mock('@libs/Permissions');
jest.mock('../../src/libs/Navigation/Navigation', () => ({
    navigate: jest.fn(),
    isActiveRoute: jest.fn(),
    getTopmostReportId: jest.fn(),
    getActiveRoute: jest.fn(),
    getTopmostReportActionId: jest.fn(),
    isNavigationReady: jest.fn(() => Promise.resolve()),
    isDisplayedInModal: jest.fn(() => false),
    getActiveRouteWithoutParams: jest.fn(() => ''),
}));
jest.mock('../../src/libs/Navigation/navigationRef', () => ({
    getState: () => ({
        routes: [{name: 'Report'}],
    }),
    getRootState: () => ({
        routes: [],
    }),
    addListener: () => () => {},
    isReady: () => true,
}));

jest.mock('@react-navigation/native');

const REPORT_COUNT = 500;
const CURRENT_USER_ACCOUNT_ID = 1;
const OTHER_USER_ACCOUNT_ID = 2;
const WRITES_PER_SCENARIO = 10;
const UNRELATED_ACCOUNT_ID = 999999;
const HIDDEN_REPORT_ID = '999999001';
const HIDDEN_REPORT_KEY = `${ONYXKEYS.COLLECTION.REPORT}${HIDDEN_REPORT_ID}` as const;
const UNRELATED_TRANSACTION_KEY = `${ONYXKEYS.COLLECTION.TRANSACTION}999999002` as const;
const UNRELATED_POLICY_KEY = `${ONYXKEYS.COLLECTION.POLICY}999999004` as const;

const reports: ReportCollectionDataSet = Object.fromEntries(
    Array.from({length: REPORT_COUNT}, (_, index) => {
        const report = {
            ...LHNTestUtils.getFakeReport([CURRENT_USER_ACCOUNT_ID, OTHER_USER_ACCOUNT_ID], 1, true),
            lastMessageText: 'hey',
            lastVisibleActionCreated: `2025-01-01 00:00:${String(index % 60).padStart(2, '0')}.${String(index).padStart(3, '0')}`,
        };
        return [`${ONYXKEYS.COLLECTION.REPORT}${report.reportID}`, report];
    }),
);
const reportIDs = Object.values(reports).flatMap((report) => (report?.reportID ? [report.reportID] : []));

const hiddenReport = {
    ...LHNTestUtils.getFakeReport([CURRENT_USER_ACCOUNT_ID, OTHER_USER_ACCOUNT_ID], 1, false),
    reportID: HIDDEN_REPORT_ID,
    participants: {
        [CURRENT_USER_ACCOUNT_ID]: {notificationPreference: CONST.REPORT.NOTIFICATION_PREFERENCE.HIDDEN},
        [OTHER_USER_ACCOUNT_ID]: {notificationPreference: CONST.REPORT.NOTIFICATION_PREFERENCE.HIDDEN},
    },
};

function getRotatingReportID(run: number, index: number): string {
    return reportIDs.at((run * WRITES_PER_SCENARIO + index) % REPORT_COUNT) ?? HIDDEN_REPORT_ID;
}

type Write = {name: string; write: (run: number, index: number) => Promise<unknown>};

const writes: Write[] = [
    {
        name: 'a report moves to the top of the list',
        write: (run, index) =>
            Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${getRotatingReportID(run, index)}`, {
                lastVisibleActionCreated: `2026-01-01 00:${String(run % 60).padStart(2, '0')}:${String(index).padStart(2, '0')}.000`,
            }),
    },
    {
        name: 'a displayed report changes a field that does not affect the order',
        write: (run, index) => Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${getRotatingReportID(run, index)}`, {lastMessageText: `hey ${run}-${index}`}),
    },
    {
        name: 'a report hidden from the LHN changes',
        write: (run, index) => Onyx.merge(HIDDEN_REPORT_KEY, {lastMessageText: `hidden ${run}-${index}`}),
    },
    {
        name: 'an unrelated transaction changes',
        write: (run, index) => Onyx.merge(UNRELATED_TRANSACTION_KEY, {amount: 100 + run * WRITES_PER_SCENARIO + index}),
    },
    {
        name: 'an unrelated policy changes',
        write: (run, index) => Onyx.merge(UNRELATED_POLICY_KEY, {name: `Policy ${run}-${index}`}),
    },
    {
        name: 'an unrelated personal detail changes',
        write: (run, index) => Onyx.merge(ONYXKEYS.PERSONAL_DETAILS_LIST, {[UNRELATED_ACCOUNT_ID]: {accountID: UNRELATED_ACCOUNT_ID, displayName: `Someone ${run}-${index}`}}),
    },
    {
        name: 'a draft comment is added to a report',
        write: (run, index) => Onyx.set(`${ONYXKEYS.COLLECTION.REPORT_DRAFT_COMMENT}${getRotatingReportID(run, index)}`, `draft ${run}-${index}`),
    },
];

describe('SidebarLinks ordering writes', () => {
    beforeAll(() => {
        Onyx.init({
            keys: ONYXKEYS,
            evictableKeys: [ONYXKEYS.COLLECTION.REPORT_ACTIONS],
        });
        // Required lazily so LHNTestUtils registers its @react-navigation/native mock before the engine's imports load it
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        require('@userActions/OnyxDerived').default();
    });

    beforeEach(async () => {
        global.fetch = TestHelper.getGlobalFetchMock();
        wrapOnyxWithWaitForBatchedUpdates(Onyx);
        setHasRadio(true);
        await TestHelper.signInWithTestUser(CURRENT_USER_ACCOUNT_ID, 'email1@test.com', undefined, undefined, 'One');
        await waitForBatchedUpdates();

        // Given 500 reports in the LHN sorted by most recent activity, one report hidden from the LHN and unrelated records
        await Onyx.multiSet({
            [ONYXKEYS.PERSONAL_DETAILS_LIST]: LHNTestUtils.fakePersonalDetails,
            [ONYXKEYS.BETAS]: [CONST.BETAS.DEFAULT_ROOMS],
            [ONYXKEYS.NVP_PRIORITY_MODE]: CONST.PRIORITY_MODE.DEFAULT,
            [ONYXKEYS.IS_LOADING_REPORT_DATA]: false,
            [HIDDEN_REPORT_KEY]: hiddenReport,
            [UNRELATED_TRANSACTION_KEY]: {transactionID: '999999002', reportID: '999999003', amount: 100, currency: CONST.CURRENCY.USD},
            [UNRELATED_POLICY_KEY]: {id: '999999004', name: 'Unrelated', type: CONST.POLICY.TYPE.TEAM, role: CONST.POLICY.ROLE.ADMIN, owner: 'email1@test.com'},
            ...reports,
        });
        await waitForBatchedUpdates();
    });

    afterEach(async () => {
        await Onyx.clear();
        await waitForBatchedUpdates();
    });

    describe.each(writes)('when $name', ({write}) => {
        test('should re-render the LHN', async () => {
            // Reassure runs the scenario several times against one seeded Onyx, so every write uses a different run number
            let run = 0;
            const scenario = async () => {
                await screen.findByTestId('lhn-options-list');

                // When the write happens
                for (let index = 0; index < WRITES_PER_SCENARIO; index++) {
                    await write(run, index);
                    await waitForBatchedUpdates();
                }
                run++;
            };

            // Then reassure measures what the write costs the LHN
            await measureRenders(<LHNTestUtils.MockedSidebarLinks />, {scenario});
        });

        test('should take wall time to write', async () => {
            // Given a mounted LHN, so the measurement covers subscribers, selectors, comparisons and renders together
            render(<LHNTestUtils.MockedSidebarLinks />);
            await screen.findByTestId('lhn-options-list');
            let run = 0;

            // When the write happens
            await measureAsyncFunction(async () => {
                for (let index = 0; index < WRITES_PER_SCENARIO; index++) {
                    await write(run, index);
                    await waitForBatchedUpdates();
                }
                run++;
            });

            // Then reassure measures the wall time of the writes
        });
    });
});
