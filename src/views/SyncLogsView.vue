<script setup lang="ts">
import { ref, computed } from 'vue';
import { ChevronDown, ChevronRight, Trash } from '@lucide/vue';
import { useAppAutoSync, isIdleRun } from '@/composables/useAppAutoSync';
import type { SyncLogEntry, SyncRunRecord } from '@/types/sync';
import { formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import GoogleSyncButton from '@/components/GoogleSyncButton.vue';
import PageTitle from '@/components/PageTitle.vue';

type LogFilter = 'all' | 'imported' | 'updated' | 'deleted' | 'info' | 'error';
type ScopeFilter = 'all' | 'bookings' | 'finance';
type LogDomain = 'booking' | 'finance' | 'staging' | 'system';

interface RunMeta {
    label: string;
    dotClass: string;
    textClass: string;
}

interface DomainTag {
    domain: LogDomain;
    label: string;
}

interface RunViewData {
    meta: RunMeta;
    tags: DomainTag[];
    summary: string;
}

const FILTER_OPTIONS: readonly { label: string; value: LogFilter }[] = [
    { label: 'All', value: 'all' },
    { label: 'Imported', value: 'imported' },
    { label: 'Updated', value: 'updated' },
    { label: 'Deleted', value: 'deleted' },
    { label: 'Info', value: 'info' },
    { label: 'Errors', value: 'error' },
];
const SCOPE_OPTIONS: readonly { label: string; value: ScopeFilter }[] = [
    { label: 'All Scopes', value: 'all' },
    { label: 'Bookings', value: 'bookings' },
    { label: 'Finance', value: 'finance' },
];
const DOMAIN_LABELS: Record<LogDomain, string> = {
    booking: 'Booking',
    finance: 'Finance',
    staging: 'Staging',
    system: 'System',
};
const DOMAIN_ORDER: readonly LogDomain[] = ['booking', 'finance', 'staging', 'system'];
const CURRENCY_FIELDS: ReadonlySet<string> = new Set([
    'payout',
    'ownerPayout',
    'amount',
    'targetAmount',
    'buyPriceTotal',
]);
const WEIGHT_FIELDS: ReadonlySet<string> = new Set(['weightGrams', 'goldWeightGrams']);

const { isSyncing, syncHistory, maxIdleSyncs, clearSyncHistory } = useAppAutoSync();

const activeFilter = ref<LogFilter>('all');
const activeScope = ref<ScopeFilter>('all');
const expandedRunIds = ref<Set<string>>(new Set());

const visibleRuns = computed<SyncRunRecord[]>(() =>
    syncHistory.value.filter((run) => !isIdleRun(run))
);
const totalChanges = computed<number>(() =>
    visibleRuns.value.reduce((sum, run) => {
        const recordChanges = run.importedCount + run.updatedCount + run.deletedCount;
        return (
            sum +
            (recordChanges > 0
                ? recordChanges
                : run.logs.filter((l) => l.type === 'finance').length)
        );
    }, 0)
);
const failedRunsCount = computed<number>(
    () => visibleRuns.value.filter((run) => !run.success).length
);
const latestRun = computed<SyncRunRecord | null>(() => visibleRuns.value[0] ?? null);
const filteredRuns = computed<SyncRunRecord[]>(() => {
    const scopeScoped =
        activeScope.value === 'all'
            ? visibleRuns.value
            : visibleRuns.value.filter((run) => matchesScope(run, activeScope.value));

    if (activeFilter.value === 'all') return scopeScoped;

    return scopeScoped
        .map((run) => ({
            ...run,
            logs: run.logs.filter((log) => matchesTypeFilter(log, activeFilter.value)),
        }))
        .filter((run) => {
            if (activeFilter.value === 'error' && !run.success) return true;
            return run.logs.length > 0;
        });
});
const runViewMap = computed<Map<string, RunViewData>>(() => {
    const map = new Map<string, RunViewData>();
    for (const run of filteredRuns.value) {
        map.set(run.id, {
            meta: getRunMeta(run),
            tags: getRowDomainTags(run),
            summary: getRunSummaryMessage(run),
        });
    }
    return map;
});

function getLogDomain(run: SyncRunRecord, log: SyncLogEntry): LogDomain {
    if (
        log.bookingId === 'SYSTEM-SYNC' ||
        log.bookingId === 'MANUAL-SYNC' ||
        log.bookingId === 'GOOGLE-DISCONNECT' ||
        log.bookingId === 'SYNC-ERROR' ||
        log.propertyId === 'System' ||
        log.propertyId === 'all'
    ) {
        return 'system';
    }
    if (log.bookingId === 'STAGING-QUEUE' || log.propertyId === 'Staging') {
        return 'staging';
    }
    if (
        log.type === 'finance' ||
        run.scope === 'finance' ||
        log.bookingId === 'FINANCE-SYNC' ||
        log.propertyId === 'Finance Tracker'
    ) {
        return 'finance';
    }
    return 'booking';
}
function getRowDomainTags(run: SyncRunRecord): DomainTag[] {
    if (run.scope === 'bookings') {
        return [{ domain: 'booking', label: DOMAIN_LABELS.booking }];
    }
    if (run.scope === 'finance') {
        return [{ domain: 'finance', label: DOMAIN_LABELS.finance }];
    }
    const found = new Set<LogDomain>();
    for (const log of run.logs) {
        found.add(getLogDomain(run, log));
    }
    const ordered = DOMAIN_ORDER.filter((domain) => found.has(domain));
    if (ordered.length === 0) {
        return [{ domain: 'system', label: DOMAIN_LABELS.system }];
    }
    return ordered.map((domain) => ({ domain, label: DOMAIN_LABELS[domain] }));
}
function matchesTypeFilter(log: SyncLogEntry, filter: LogFilter): boolean {
    if (filter === 'all') return true;
    if (filter === 'updated') return log.type === 'updated' || log.type === 'finance';
    return log.type === filter;
}
function matchesScope(run: SyncRunRecord, scope: ScopeFilter): boolean {
    if (scope === 'all') return true;
    if (run.scope === scope) return true;
    const targetDomain: LogDomain = scope === 'finance' ? 'finance' : 'booking';
    return run.logs.some((log) => getLogDomain(run, log) === targetDomain);
}
function formatShortTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleString('en-GB', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });
}
function formatRelativeTime(iso: string): string {
    const ms = Date.now() - Date.parse(iso);
    if (Number.isNaN(ms) || ms < 0) return 'just now';
    const sec = Math.floor(ms / 1000);
    if (sec < 60) return `${sec}s ago`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    return `${Math.floor(hr / 24)}d ago`;
}
function formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
}
function formatDiffValue(field: string, value: unknown): string {
    if (value === undefined || value === null || String(value).trim() === '') {
        return '(empty)';
    }
    const numericVal = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(numericVal) && CURRENCY_FIELDS.has(field)) {
        return formatIDR(numericVal);
    }
    if (Number.isFinite(numericVal) && WEIGHT_FIELDS.has(field)) {
        return `${numericVal}g`;
    }
    return String(value);
}
function isExpanded(runId: string): boolean {
    return expandedRunIds.value.has(runId);
}
function toggleRun(runId: string): void {
    const next = new Set(expandedRunIds.value);
    if (next.has(runId)) {
        next.delete(runId);
    } else {
        next.add(runId);
    }
    expandedRunIds.value = next;
}
function handleClearHistory(): void {
    const confirmed = window.confirm('Clear all saved sync audit logs?');
    if (!confirmed) return;

    expandedRunIds.value = new Set();
    clearSyncHistory();
}
function getRunMeta(run: SyncRunRecord): RunMeta {
    if (!run.success) {
        return { label: 'Error', dotClass: 'bg-rose-400', textClass: 'text-rose-400' };
    }
    if (run.logs.some((l) => l.bookingId === 'GOOGLE-DISCONNECT')) {
        return { label: 'Disconnect', dotClass: 'bg-amber-400', textClass: 'text-amber-300' };
    }
    if (run.deletedCount > 0 && run.importedCount === 0 && run.updatedCount === 0) {
        return { label: 'Deleted', dotClass: 'bg-rose-400', textClass: 'text-rose-400' };
    }
    if (run.importedCount > 0 && run.updatedCount === 0 && run.deletedCount === 0) {
        const isBulkSync = run.logs.some(
            (l) => l.bookingId === 'MANUAL-SYNC' || l.bookingId === 'SYSTEM-SYNC'
        );
        return {
            label: run.trigger === 'manual' && !isBulkSync ? 'Added' : 'Imported',
            dotClass: 'bg-lime-400',
            textClass: 'text-lime-400',
        };
    }
    if (run.importedCount > 0 || run.updatedCount > 0 || run.deletedCount > 0) {
        return { label: 'Updated', dotClass: 'bg-emerald-400', textClass: 'text-emerald-400' };
    }
    if (run.logs.some((l) => l.type === 'finance')) {
        return { label: 'Updated', dotClass: 'bg-emerald-400', textClass: 'text-emerald-400' };
    }
    if (run.logs.some((l) => l.bookingId === 'SYSTEM-SYNC' || l.bookingId === 'MANUAL-SYNC')) {
        return { label: 'Info', dotClass: 'bg-sky-400', textClass: 'text-sky-400' };
    }
    return { label: 'Updated', dotClass: 'bg-emerald-400', textClass: 'text-emerald-400' };
}
function getLogActionLabel(run: SyncRunRecord, log: SyncLogEntry): string {
    if (log.type === 'finance') {
        if (/\badded\b|^\+\d/i.test(log.guestName)) return 'Imported';
        if (/\bdeleted\b|^-\d/i.test(log.guestName)) return 'Deleted';
        return 'Updated';
    }
    if (log.type === 'imported') return run.trigger === 'manual' ? 'Added' : 'Imported';
    return log.type;
}
function getLogActionBadgeClass(run: SyncRunRecord, log: SyncLogEntry): string {
    const label = getLogActionLabel(run, log).toLowerCase();
    if (label === 'info') return 'border-sky-500/20 bg-sky-500/10 text-sky-300';
    if (label === 'added' || label === 'imported') {
        return 'border-lime-500/20 bg-lime-500/10 text-lime-400';
    }
    if (label === 'updated') return 'border-sky-500/20 bg-sky-500/10 text-sky-400';
    if (label === 'deleted') return 'border-rose-500/20 bg-rose-500/10 text-rose-400';
    return 'border-rose-500/40 bg-rose-500/20 text-rose-300';
}
function getDomainBadgeClass(domain: LogDomain): string {
    if (domain === 'finance') return 'border-purple-500/30 bg-purple-500/10 text-purple-300';
    if (domain === 'booking') return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
    if (domain === 'staging') return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
    return 'border-mist-600/50 bg-zinc-800/70 text-mist-300';
}
function getRunSummaryMessage(run: SyncRunRecord): string {
    if (!run.success) return run.errorMessage || 'Sync failed';
    const disconnectLog = run.logs.find((l) => l.bookingId === 'GOOGLE-DISCONNECT');
    if (disconnectLog) {
        return disconnectLog.guestName || 'Disconnected from Google Auth';
    }
    const singleAction = run.logs.length === 1 ? run.logs[0] : undefined;
    if (singleAction && run.trigger === 'manual' && singleAction.type !== 'error') {
        return singleAction.guestName;
    }

    const parts: string[] = [];
    if (run.importedCount > 0) parts.push(`${run.importedCount} added`);
    if (run.updatedCount > 0) parts.push(`${run.updatedCount} updated`);
    if (run.deletedCount > 0) parts.push(`${run.deletedCount} deleted`);
    if (parts.length > 0) return parts.join(', ');

    const financeChanges = run.logs.filter((l) => l.type === 'finance').length;
    if (financeChanges > 0) return `${financeChanges} finance table(s) changed`;

    return run.logs[0]?.guestName ?? 'Event recorded';
}
</script>

<template>
    <div class="flex h-full flex-col space-y-4 overflow-hidden p-4">
        <div class="flex shrink-0 flex-wrap items-start justify-between gap-3">
            <PageTitle>
                <template #title>Sync Logs</template>
                <template #subtitle>
                    Audit history of booking, finance, and Google Sheets activity
                </template>
            </PageTitle>

            <div class="flex items-center gap-2">
                <GoogleSyncButton scope="all" />
                <AppButton
                    v-if="visibleRuns.length > 0"
                    label="Clear Logs"
                    variant="text"
                    color="rose"
                    @click="handleClearHistory">
                    <template #icon>
                        <Trash />
                    </template>
                </AppButton>
            </div>
        </div>

        <div class="grid shrink-0 grid-cols-2 gap-3 xl:grid-cols-4">
            <div class="space-y-1 rounded-md border border-mist-800 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Saved Runs
                </h3>
                <p class="font-mono text-lg font-extrabold text-mist-200">
                    {{ visibleRuns.length }}
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Last Status
                </h3>
                <p
                    class="font-mono text-lg font-extrabold"
                    :class="
                        !latestRun
                            ? 'text-mist-400'
                            : latestRun.success
                              ? 'text-lime-400'
                              : 'text-rose-400'
                    ">
                    {{ !latestRun ? '—' : latestRun.success ? 'OK' : 'Error' }}
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Total Changes
                </h3>
                <p class="font-mono text-lg font-extrabold text-mist-200">
                    {{ totalChanges }}
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-zinc-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">Errors</h3>
                <p
                    class="font-mono text-lg font-extrabold"
                    :class="failedRunsCount > 0 ? 'text-rose-400' : 'text-mist-200'">
                    {{ failedRunsCount }}
                </p>
            </div>
        </div>

        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
                <button
                    v-for="opt in FILTER_OPTIONS"
                    :key="opt.value"
                    type="button"
                    class="cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition"
                    :class="
                        activeFilter === opt.value
                            ? 'border-lime-500/40 bg-lime-500/10 text-lime-300'
                            : 'border-mist-800 bg-zinc-900 text-mist-400 hover:text-mist-200'
                    "
                    @click="activeFilter = opt.value">
                    {{ opt.label }}
                </button>
            </div>

            <div class="flex flex-wrap items-center gap-1.5">
                <button
                    v-for="opt in SCOPE_OPTIONS"
                    :key="opt.value"
                    type="button"
                    class="cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition"
                    :class="
                        activeScope === opt.value
                            ? 'border-sky-500/40 bg-sky-500/10 text-sky-300'
                            : 'border-mist-800 bg-zinc-900 text-mist-400 hover:text-mist-200'
                    "
                    @click="activeScope = opt.value">
                    {{ opt.label }}
                </button>
            </div>
        </div>

        <div
            class="min-h-0 flex-1 overflow-auto rounded-md border border-mist-800 bg-zinc-900 shadow-md">
            <div
                class="sticky top-0 z-10 grid min-w-180 grid-cols-12 items-center border-b border-mist-800 bg-zinc-950/60 px-4 py-2.5 text-xs font-medium text-mist-400 uppercase backdrop-blur-md">
                <span class="col-span-3 pl-5">Time</span>
                <span class="col-span-2">Level</span>
                <span class="col-span-2">Type</span>
                <span class="col-span-4">Message</span>
                <span class="col-span-1 text-right">Age</span>
            </div>

            <div
                v-if="isSyncing"
                class="grid min-w-180 grid-cols-12 items-center border-b border-mist-800/70 bg-indigo-500/8 px-4 py-2.5 text-xs text-indigo-300">
                <span class="col-span-3 flex items-center gap-2 font-mono">
                    <span class="h-2 w-2 shrink-0 animate-ping rounded-full bg-indigo-400" />
                    <span>Running...</span>
                </span>
                <span class="col-span-2">Syncing</span>
                <span class="col-span-2 font-mono text-indigo-300/80">all</span>
                <span class="col-span-5">Fetching latest Google Sheets data...</span>
            </div>

            <div
                v-if="filteredRuns.length === 0 && !isSyncing"
                class="p-8 text-center text-xs text-mist-400">
                No sync logs match the current filter.
            </div>

            <div
                v-else
                class="divide-y divide-mist-800/60">
                <div
                    v-for="run in filteredRuns"
                    :key="run.id">
                    <button
                        type="button"
                        class="grid w-full min-w-180 cursor-pointer grid-cols-12 items-center px-4 py-2.5 text-left text-xs transition"
                        :class="[
                            !run.success
                                ? 'bg-rose-500/10 hover:bg-rose-500/15'
                                : isExpanded(run.id)
                                  ? 'bg-zinc-800/50'
                                  : 'hover:bg-zinc-800/35',
                        ]"
                        @click="toggleRun(run.id)">
                        <div class="col-span-3 flex items-center gap-2 font-mono text-mist-300">
                            <component
                                :is="isExpanded(run.id) ? ChevronDown : ChevronRight"
                                class="shrink-0 text-mist-500" />
                            <span class="truncate">{{ formatShortTime(run.timestamp) }}</span>
                        </div>

                        <div class="col-span-2">
                            <div class="flex items-center gap-1.5 font-medium">
                                <span
                                    class="h-1.5 w-1.5 shrink-0 rounded-full"
                                    :class="runViewMap.get(run.id)?.meta.dotClass" />
                                <span :class="runViewMap.get(run.id)?.meta.textClass">
                                    {{ runViewMap.get(run.id)?.meta.label }}
                                </span>
                            </div>
                            <span class="pl-3 font-mono text-[10px] text-mist-500">
                                {{ formatDuration(run.durationMs) }}
                            </span>
                        </div>

                        <div class="col-span-2 flex flex-wrap items-center gap-1 pr-2">
                            <span
                                v-for="tag in runViewMap.get(run.id)?.tags ?? []"
                                :key="tag.domain"
                                class="rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
                                :class="getDomainBadgeClass(tag.domain)">
                                {{ tag.label }}
                            </span>
                        </div>

                        <div class="col-span-4 truncate pr-2 text-mist-300">
                            {{ runViewMap.get(run.id)?.summary }}
                        </div>

                        <div class="col-span-1 text-right font-mono text-[11px] text-mist-500">
                            {{ formatRelativeTime(run.timestamp) }}
                        </div>
                    </button>

                    <div
                        v-if="isExpanded(run.id)"
                        class="min-w-180 space-y-3 border-t border-mist-800/80 bg-zinc-950/50 p-4 text-xs">
                        <dl class="grid grid-cols-1 gap-x-4 gap-y-1.5 font-mono text-[11px]">
                            <div class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Timestamp</dt>
                                <dd class="text-mist-200">{{ run.timestamp }}</dd>
                            </div>
                            <div class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Run ID</dt>
                                <dd class="text-mist-300">{{ run.id }}</dd>
                            </div>
                            <div class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Status</dt>
                                <dd :class="runViewMap.get(run.id)?.meta.textClass">
                                    {{ runViewMap.get(run.id)?.meta.label }}
                                </dd>
                            </div>
                            <div class="flex items-center">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Type</dt>
                                <dd class="flex flex-wrap gap-1">
                                    <span
                                        v-for="tag in runViewMap.get(run.id)?.tags ?? []"
                                        :key="tag.domain"
                                        class="rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
                                        :class="getDomainBadgeClass(tag.domain)">
                                        {{ tag.label }}
                                    </span>
                                </dd>
                            </div>
                            <div class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Duration</dt>
                                <dd class="text-mist-300">{{ formatDuration(run.durationMs) }}</dd>
                            </div>
                            <div
                                v-if="run.idleStreak"
                                class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Idle Streak</dt>
                                <dd class="text-amber-300">
                                    {{ run.idleStreak }} / {{ maxIdleSyncs }}
                                </dd>
                            </div>
                            <div
                                v-if="run.errorMessage"
                                class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Error</dt>
                                <dd class="text-rose-300">{{ run.errorMessage }}</dd>
                            </div>
                        </dl>

                        <div
                            v-if="run.logs.length > 0"
                            class="space-y-1.5 border-t border-mist-800/80 pt-3">
                            <div
                                v-for="(log, idx) in run.logs"
                                :key="`${run.id}-${idx}`"
                                class="space-y-1.5 rounded border border-mist-800/80 bg-zinc-900/70 px-3 py-2 text-xs">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <div class="flex flex-wrap items-center gap-1.5">
                                        <span
                                            class="rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
                                            :class="getLogActionBadgeClass(run, log)">
                                            {{ getLogActionLabel(run, log) }}
                                        </span>
                                        <span
                                            class="rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
                                            :class="getDomainBadgeClass(getLogDomain(run, log))">
                                            {{ DOMAIN_LABELS[getLogDomain(run, log)] }}
                                        </span>
                                        <span class="font-medium text-mist-200">
                                            {{ log.guestName }}
                                        </span>
                                        <span class="font-mono text-[11px] text-mist-500">
                                            ({{ log.bookingId }})
                                        </span>
                                    </div>
                                    <span class="font-mono text-[10px] text-mist-400 capitalize">
                                        {{ log.propertyId }}
                                    </span>
                                </div>

                                <div
                                    v-if="log.diffs && log.diffs.length > 0"
                                    class="space-y-1 rounded bg-zinc-950/60 p-2 font-mono text-[11px]">
                                    <div
                                        v-for="d in log.diffs"
                                        :key="d.field"
                                        class="flex flex-wrap items-center gap-2 text-mist-300">
                                        <span class="font-semibold text-mist-400 capitalize">
                                            {{ d.field }}:
                                        </span>
                                        <div>
                                            <span class="mr-1 text-rose-400 line-through">
                                                {{ formatDiffValue(d.field, d.oldValue) }}
                                            </span>
                                            →
                                            <span class="ml-1 font-semibold text-lime-400">
                                                {{ formatDiffValue(d.field, d.newValue) }}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
