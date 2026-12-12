// server/src/scheduler.ts
// Background schedulers for auto-ingestion. Started from index.ts after the
// server boots. Three independent intervals, each guarded so it's a no-op when
// its credentials/config are absent (so a GitHub-only deployment doesn't spam
// errors trying to poll Jira/Slack):
//
//   1. Extraction worker  — always on; drains the RawEvent queue (WORKER_INTERVAL_MS).
//   2. Jira poller        — only if JIRA_* configured (JIRA_POLL_INTERVAL_MS).
//   3. Slack poller       — only if SLACK_BOT_TOKEN set (SLACK_POLL_INTERVAL_MS).
//
// setInterval (not top-level await) matches the CJS/es2016 target. Each tick is
// wrapped so a thrown error is logged, never crashes the process.

import { PrismaClient } from '@prisma/client';
import { runExtractionOnce } from './ingestion/extractionWorker';
import { pollJiraOnce, jiraConfigured } from './ingestion/jiraClient';
import { pollSlackOnce, slackConfigured } from './ingestion/slackClient';

function intFromEnv(name: string, fallback: number): number {
    const v = Number(process.env[name]);
    return Number.isFinite(v) && v > 0 ? v : fallback;
}

function runGuarded(label: string, fn: () => Promise<unknown>): void {
    fn().catch((e) => console.error(`[scheduler:${label}]`, e));
}

/**
 * Wire up the background intervals. Returns a stop() to clear them (used in tests
 * / graceful shutdown). The mock provider path still works offline — the worker
 * just classifies with the deterministic heuristic and no network is touched.
 */
export function startScheduler(prisma: PrismaClient): { stop: () => void } {
    const timers: NodeJS.Timeout[] = [];

    const workerMs = intFromEnv('WORKER_INTERVAL_MS', 15000);
    timers.push(setInterval(() => runGuarded('worker', () => runExtractionOnce(prisma)), workerMs));
    console.log(`⏱️  Extraction worker every ${workerMs}ms`);

    if (jiraConfigured()) {
        const jiraMs = intFromEnv('JIRA_POLL_INTERVAL_MS', 60000);
        timers.push(setInterval(() => runGuarded('jira', () => pollJiraOnce(prisma)), jiraMs));
        console.log(`⏱️  Jira poller every ${jiraMs}ms`);
    }

    if (slackConfigured()) {
        const slackMs = intFromEnv('SLACK_POLL_INTERVAL_MS', 60000);
        timers.push(setInterval(() => runGuarded('slack', () => pollSlackOnce(prisma)), slackMs));
        console.log(`⏱️  Slack poller every ${slackMs}ms`);
    }

    return {
        stop: () => {
            timers.forEach((t) => clearInterval(t));
        }
    };
}
