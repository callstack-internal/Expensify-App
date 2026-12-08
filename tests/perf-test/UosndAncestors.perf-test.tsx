import {screen} from '@testing-library/react-native';

import useAncestors from '@hooks/useAncestors';

import CONST from '@src/CONST';
import ONYXKEYS from '@src/ONYXKEYS';
import type {Report, ReportActions} from '@src/types/onyx';

import {appendFileSync} from 'fs';
import React from 'react';
import {Text, View} from 'react-native';
import Onyx from 'react-native-onyx';
import {measureRenders} from 'reassure';

import waitForBatchedUpdates from '../utils/waitForBatchedUpdates';

const REPORT_COUNT = 3000;
const REPORTS_WITH_ACTIONS = 400;
const CONSUMERS = 5;
const WRITES = 10;
const ROOT_ID = '900001';
const MIDDLE_ID = '900002';
const THREAD_ID = '900003';
const ROOT_ACTION_ID = '5001';
const MIDDLE_ACTION_ID = '5002';

// Wall time of the write loop goes to a file because Reassure only measures render durations, not the selectors Onyx runs on each write
function recordWallTime(label: string, startedAt: number) {
    if (!process.env.UOSND_WALL_FILE) {
        return;
    }
    appendFileSync(process.env.UOSND_WALL_FILE, `${label} ${(performance.now() - startedAt).toFixed(2)}\n`);
}

const DATE = '2024-01-01 10:00:00.000';

function action(reportID: string, reportActionID: string, text: string) {
    return {
        reportID,
        reportActionID,
        actionName: CONST.REPORT.ACTIONS.TYPE.ADD_COMMENT,
        created: DATE,
        message: [{type: 'COMMENT', html: text, text}],
    };
}

const reports: Record<string, Report> = {};
const reportActions: Record<string, ReportActions> = {};
for (let i = 0; i < REPORT_COUNT; i++) {
    reports[`${ONYXKEYS.COLLECTION.REPORT}${i + 1}`] = {reportID: `${i + 1}`, reportName: `Chat ${i + 1}`, lastReadTime: DATE};
}
for (let i = 0; i < REPORTS_WITH_ACTIONS; i++) {
    const id = `${i + 1}`;
    reportActions[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${id}`] = {[`${i * 10 + 1}`]: action(id, `${i * 10 + 1}`, 'hello'), [`${i * 10 + 2}`]: action(id, `${i * 10 + 2}`, 'world')};
}
reports[`${ONYXKEYS.COLLECTION.REPORT}${ROOT_ID}`] = {reportID: ROOT_ID, reportName: 'Root', lastReadTime: DATE};
reports[`${ONYXKEYS.COLLECTION.REPORT}${MIDDLE_ID}`] = {reportID: MIDDLE_ID, reportName: 'Middle', parentReportID: ROOT_ID, parentReportActionID: ROOT_ACTION_ID, lastReadTime: DATE};
const threadReport: Report = {reportID: THREAD_ID, reportName: 'Thread', parentReportID: MIDDLE_ID, parentReportActionID: MIDDLE_ACTION_ID};
reports[`${ONYXKEYS.COLLECTION.REPORT}${THREAD_ID}`] = threadReport;
reportActions[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${ROOT_ID}`] = {[ROOT_ACTION_ID]: action(ROOT_ID, ROOT_ACTION_ID, 'root action')};
reportActions[`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${MIDDLE_ID}`] = {[MIDDLE_ACTION_ID]: action(MIDDLE_ID, MIDDLE_ACTION_ID, 'middle action')};

function Consumer() {
    const ancestors = useAncestors(threadReport);
    return <Text testID="Consumer">{ancestors.map((ancestor) => `${ancestor.report.reportName}:${ancestor.reportAction.message?.[0]?.text}`).join('|')}</Text>;
}

function Consumers() {
    return (
        <View>
            {Array.from({length: CONSUMERS}, (_, index) => (
                // eslint-disable-next-line react/no-array-index-key
                <Consumer key={index} />
            ))}
        </View>
    );
}

describe('useAncestors on unrelated writes', () => {
    beforeAll(() => {
        Onyx.init({keys: ONYXKEYS});
    });

    beforeEach(async () => {
        await Onyx.multiSet({...reports, ...reportActions} as never);
        await waitForBatchedUpdates();
    });

    afterEach(async () => {
        await Onyx.clear();
        await waitForBatchedUpdates();
    });

    test('[useAncestors] should not re-render 5 consumers on 10 unrelated report writes', async () => {
        let run = 0;
        const scenario = async () => {
            await screen.findAllByTestId('Consumer');
            const startedAt = performance.now();
            for (let i = 0; i < WRITES; i++) {
                await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${(i % 100) + 1}`, {reportName: `Renamed ${run}-${i}`});
                await waitForBatchedUpdates();
            }
            recordWallTime('report', startedAt);
            run++;
        };
        await measureRenders(<Consumers />, {scenario});
    });

    test('[useAncestors] should not re-render 5 consumers on 10 unrelated report action writes', async () => {
        let run = 0;
        const scenario = async () => {
            await screen.findAllByTestId('Consumer');
            const startedAt = performance.now();
            for (let i = 0; i < WRITES; i++) {
                const id = `${(i % 100) + 1}`;
                const actionID = `${100000 + run * 100 + i}`;
                await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${id}`, {[actionID]: action(id, actionID, `new ${run}-${i}`)});
                await waitForBatchedUpdates();
            }
            recordWallTime('action', startedAt);
            run++;
        };
        await measureRenders(<Consumers />, {scenario});
    });

    test('[useAncestors] should re-render 5 consumers when the parent report and parent action change', async () => {
        let run = 0;
        const scenario = async () => {
            await screen.findAllByTestId('Consumer');
            await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT}${MIDDLE_ID}`, {reportName: `Middle ${run}`});
            await waitForBatchedUpdates();
            await Onyx.merge(`${ONYXKEYS.COLLECTION.REPORT_ACTIONS}${MIDDLE_ID}`, {[MIDDLE_ACTION_ID]: {message: [{type: 'COMMENT', html: `edited ${run}`, text: `edited ${run}`}]}});
            await waitForBatchedUpdates();
            run++;
        };
        await measureRenders(<Consumers />, {scenario});
    });
});
