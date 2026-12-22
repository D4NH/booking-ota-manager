<script setup lang="ts">
import { ref, computed } from 'vue';
import { ChevronDown, ChevronRight, Trash } from '@lucide/vue';
import { useAppAutoSync } from '@/composables/useAppAutoSync';
import type { SyncLogEntry, SyncRunRecord } from '@/types/sync';
import AppButton from '@/components/ui/AppButton.vue';
import GoogleSyncButton from '@/components/GoogleSyncButton.vue';
import PageTitle from '@/components/PageTitle.vue';

type LogFilter = 'all' | SyncLogEntry['type'];

const FILTER_OPTIONS: readonly { label: string; value: LogFilter }[] = [
    { label: 'All', value: 'all' },
    { label: 'Imported', value: 'imported' },
    { label: 'Updated', value: 'updated' },
    { label: 'Deleted', value: 'deleted' },
    { label: 'Finance', value: 'finance' },
    { label: 'Info', value: 'info' },
    { label: 'Errors', value: 'error' },
];

const { isSyncing, syncHistory, maxIdleSyncs, clearSyncHistory } = useAppAutoSync();

const activeFilter = ref<LogFilter>('all');
const expandedRunIds = ref<Set<string>>(new Set());

const totalChanges = computed<number>(() =>
    syncHistory.value.reduce(
        (sum, run) => sum + run.importedCount + run.updatedCount + run.deletedCount,
        0
    )
);
const failedRunsCount = computed<number>(
    () => syncHistory.value.filter((run) => !run.success).length
);
const latestRun = computed<SyncRunRecord | null>(() => syncHistory.value[0] ?? null);
const filteredRuns = computed<SyncRunRecord[]>(() => {
    if (activeFilter.value === 'all') return syncHistory.value;

    return syncHistory.value
        .map((run) => ({
            ...run,
            logs: run.logs.filter((log) => log.type === activeFilter.value),
        }))
        .filter((run) => {
            if (activeFilter.value === 'error' && !run.success) return true;
            return run.logs.length > 0;
        });
});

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
function getRunDotClass(run: SyncRunRecord): string {
    if (!run.success) return 'bg-rose-400';
    if (run.logs.some((l) => l.bookingId === 'AUTO-DISCONNECT')) return 'bg-amber-400';
    if (run.logs.length > 0) return 'bg-emerald-400';
    return 'bg-sky-400';
}
function getRunLevelLabel(run: SyncRunRecord): string {
    if (!run.success) return 'Error';
    if (run.logs.some((l) => l.bookingId === 'AUTO-DISCONNECT')) return 'Disconnect';
    if (run.logs.length > 0) return 'Updated';
    return 'Info';
}
function getRunLevelTextClass(run: SyncRunRecord): string {
    if (!run.success) return 'text-rose-400';
    if (run.logs.some((l) => l.bookingId === 'AUTO-DISCONNECT')) return 'text-amber-300';
    if (run.logs.length > 0) return 'text-emerald-400';
    return 'text-sky-400';
}
function getRunSummaryMessage(run: SyncRunRecord): string {
    if (!run.success) return run.errorMessage || 'Sync failed';
    if (run.logs.some((l) => l.bookingId === 'AUTO-DISCONNECT')) {
        return `Disconnected after ${maxIdleSyncs} idle auto-syncs`;
    }
    if (run.logs.length === 0) {
        return run.idleStreak
            ? `No changes (idle ${run.idleStreak}/${maxIdleSyncs})`
            : 'No changes detected';
    }
    const parts: string[] = [];
    if (run.importedCount > 0) parts.push(`${run.importedCount} imported`);
    if (run.updatedCount > 0) parts.push(`${run.updatedCount} updated`);
    if (run.deletedCount > 0) parts.push(`${run.deletedCount} deleted`);
    const financeChanges = run.logs.filter((l) => l.type === 'finance').length;
    if (financeChanges > 0) parts.push(`${financeChanges} finance table(s)`);
    const infoCount = run.logs.filter((l) => l.type === 'info').length;
    if (infoCount > 0 && parts.length === 0) {
        return run.logs[0]?.guestName ?? 'Info event';
    }
    return parts.join(', ') || `${run.logs.length} event(s)`;
}
function getLogBadgeClass(type: SyncLogEntry['type']): string {
    if (type === 'info') return 'border-sky-500/20 bg-sky-500/10 text-sky-300';
    if (type === 'imported') return 'border-lime-500/20 bg-lime-500/10 text-lime-400';
    if (type === 'updated') return 'border-sky-500/20 bg-sky-500/10 text-sky-400';
    if (type === 'deleted') return 'border-rose-500/20 bg-rose-500/10 text-rose-400';
    if (type === 'finance') return 'border-purple-500/20 bg-purple-500/10 text-purple-400';
    return 'border-rose-500/40 bg-rose-500/20 text-rose-300';
}
</script>

<template>
    <div class="h-full space-y-4 overflow-y-auto p-4">
        <div class="flex flex-wrap items-start justify-between gap-3">
            <PageTitle>
                <template #title>Sync Logs</template>
                <template #subtitle>
                    Audit history of Google Sheets sync runs (auto-pruned after 30 days)
                </template>
            </PageTitle>

            <div class="flex items-center gap-2">
                <GoogleSyncButton scope="all" />
                <AppButton
                    v-if="syncHistory.length > 0"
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

        <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Saved Runs
                </h3>
                <p class="font-mono text-lg font-extrabold text-mist-200">
                    {{ syncHistory.length }}
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Last Status
                </h3>
                <p
                    class="font-mono text-lg font-extrabold"
                    :class="
                        !latestRun
                            ? 'text-mist-400'
                            : latestRun.success
                              ? 'text-emerald-400'
                              : 'text-rose-400'
                    ">
                    {{ !latestRun ? '—' : latestRun.success ? 'OK' : 'Error' }}
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">
                    Booking Changes
                </h3>
                <p class="font-mono text-lg font-extrabold text-mist-200">
                    {{ totalChanges }}
                </p>
            </div>
            <div class="space-y-1 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
                <h3 class="text-xs font-semibold tracking-wider text-mist-400 uppercase">Errors</h3>
                <p
                    class="font-mono text-lg font-extrabold"
                    :class="failedRunsCount > 0 ? 'text-rose-400' : 'text-mist-200'">
                    {{ failedRunsCount }}
                </p>
            </div>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
            <button
                v-for="opt in FILTER_OPTIONS"
                :key="opt.value"
                type="button"
                class="cursor-pointer rounded-md border px-2.5 py-1 text-xs font-medium transition"
                :class="
                    activeFilter === opt.value
                        ? 'border-lime-500/40 bg-lime-500/10 text-lime-300'
                        : 'border-mist-800 bg-mist-900 text-mist-400 hover:text-mist-200'
                "
                @click="activeFilter = opt.value">
                {{ opt.label }}
            </button>
        </div>

        <div class="overflow-x-auto rounded-md border border-mist-800 bg-mist-900 shadow-md">
            <div
                class="grid min-w-180 grid-cols-12 items-center border-b border-mist-800 bg-mist-950/60 px-4 py-2.5 text-xs font-medium text-mist-400">
                <span class="col-span-3 pl-5">Time</span>
                <span class="col-span-2">Level</span>
                <span class="col-span-2">Scope</span>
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
                                  ? 'bg-mist-800/50'
                                  : 'hover:bg-mist-800/35',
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
                                    :class="getRunDotClass(run)" />
                                <span :class="getRunLevelTextClass(run)">
                                    {{ getRunLevelLabel(run) }}
                                </span>
                            </div>
                            <span class="pl-3 font-mono text-[10px] text-mist-500">
                                {{ formatDuration(run.durationMs) }}
                            </span>
                        </div>

                        <div class="col-span-2">
                            <div class="flex items-center gap-1.5">
                                <span class="font-mono text-mist-200 uppercase">
                                    {{ run.scope }}
                                </span>
                                <span
                                    class="rounded bg-mist-800 px-1.5 py-0.5 font-mono text-[10px] text-mist-400">
                                    {{ run.trigger }}
                                </span>
                            </div>
                        </div>

                        <div class="col-span-4 truncate pr-2 text-mist-300">
                            {{ getRunSummaryMessage(run) }}
                        </div>

                        <div class="col-span-1 text-right font-mono text-[11px] text-mist-500">
                            {{ formatRelativeTime(run.timestamp) }}
                        </div>
                    </button>

                    <div
                        v-if="isExpanded(run.id)"
                        class="min-w-180 space-y-3 border-t border-mist-800/80 bg-mist-950/50 px-10 py-3.5 text-xs">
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
                                <dd :class="getRunLevelTextClass(run)">
                                    {{ getRunLevelLabel(run) }}
                                </dd>
                            </div>
                            <div class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Scope</dt>
                                <dd class="text-mist-300 uppercase">{{ run.scope }}</dd>
                            </div>
                            <div class="flex">
                                <dt class="w-28 shrink-0 font-sans text-mist-500">Trigger</dt>
                                <dd class="text-mist-300">{{ run.trigger }}</dd>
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
                                :key="idx"
                                class="space-y-1.5 rounded border border-mist-800/80 bg-mist-900/70 px-3 py-2 text-xs">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <div class="flex flex-wrap items-center gap-2">
                                        <span
                                            class="rounded border px-1.5 py-0.5 text-[10px] font-semibold tracking-wider uppercase"
                                            :class="getLogBadgeClass(log.type)">
                                            {{ log.type }}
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
                                    class="space-y-1 rounded bg-mist-950/60 p-2 font-mono text-[11px]">
                                    <div
                                        v-for="d in log.diffs"
                                        :key="String(d.field)"
                                        class="flex items-center gap-2 text-mist-300">
                                        <span class="font-semibold text-mist-400 capitalize">
                                            {{ String(d.field) }}:
                                        </span>
                                        <div>
                                            <span class="mr-1 text-rose-400 line-through">
                                                {{ String(d.oldValue) || '(empty)' }}
                                            </span>
                                            &rarr;
                                            <span class="ml-1 font-semibold text-lime-400">
                                                {{ String(d.newValue) || '(empty)' }}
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
