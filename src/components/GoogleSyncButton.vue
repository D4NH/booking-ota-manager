<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { ListCheck } from '@lucide/vue';
import { useRoute } from 'vue-router';
import { toast } from 'vue-toastflow';
import { useAppAutoSync } from '@/composables/useAppAutoSync';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import type { PropertyId } from '@/types/property';

interface Props {
    scope?: 'all' | 'bookings' | 'finance';
    propertyId?: PropertyId | 'all';
    showTimer?: boolean;
}

const { scope = 'all', propertyId = 'all', showTimer = false } = defineProps<Props>();

const { isAuthenticated, refreshAuthStatus, initAuth } = useGoogleSheets();
const {
    isSyncing,
    isEligibleToAutoSync,
    formattedCountdown,
    syncHistory,
    latestSyncFailed,
    syncAllData,
} = useAppAutoSync();
const route = useRoute();

const buttonLabel = computed<string>(() => {
    if (isSyncing.value) return 'Syncing...';
    if (!isAuthenticated.value) return 'Connect & Sync';
    if (scope === 'finance') return 'Sync Finances';
    if (scope === 'bookings') {
        return propertyId !== 'all'
            ? `Sync ${propertyId.replace(/^./, (match) => match.toUpperCase())}`
            : 'Sync Bookings';
    }
    return 'Sync All';
});

onMounted(() => {
    refreshAuthStatus();
});

async function handleSync(): Promise<void> {
    if (isSyncing.value) return;

    if (!refreshAuthStatus()) {
        try {
            await initAuth('select_account');
        } catch (authErr) {
            console.warn('[Sync] Auth aborted or failed:', authErr);
            return;
        }
    }

    try {
        await toast.loading(
            async () => {
                const res = await syncAllData({
                    force: true,
                    silent: false,
                    scope,
                    propertyId,
                });

                if (!res.success) {
                    throw new Error('Sync was interrupted or encountered errors. Check Sync Logs.');
                }
                return res;
            },
            {
                loading: {
                    title: `Syncing ${scope === 'finance' ? 'Finances' : scope === 'bookings' ? 'Bookings' : 'All Data'}...`,
                    description: 'Updating local cache with Google Sheets.',
                },
                success: (data) => ({
                    title: 'Sync Complete',
                    description:
                        scope === 'finance'
                            ? 'Financial wallets up to date.'
                            : `Imported ${data.totalImported}, updated ${data.totalUpdated}, removed ${data.totalDeleted}.`,
                }),
                error: (err) => ({
                    title: 'Sync Failed',
                    description:
                        err instanceof Error ? err.message : 'Google Sheets request failed.',
                }),
            }
        );
    } catch {}
}
</script>

<template>
    <div class="flex items-center gap-2">
        <button
            type="button"
            :disabled="isSyncing"
            class="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-xs font-semibold transition select-none disabled:opacity-50"
            :class="[
                isAuthenticated
                    ? 'border-lime-500/30 bg-lime-500/10 text-lime-300 hover:bg-lime-500/20'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20',
            ]"
            @click="handleSync">
            <span
                class="h-2 w-2 shrink-0 rounded-full"
                :class="[
                    isSyncing
                        ? 'animate-ping bg-indigo-400'
                        : isAuthenticated
                          ? 'animate-pulse bg-lime-400'
                          : 'bg-amber-400',
                ]" />
            <span>{{ buttonLabel }}</span>
        </button>

        <div
            v-if="showTimer && isAuthenticated"
            class="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 font-mono text-[11px] select-none"
            :class="[
                isEligibleToAutoSync
                    ? 'border-lime-500/30 bg-lime-500/5 text-lime-400'
                    : 'border-mist-800 bg-mist-900 text-mist-400',
            ]"
            :title="
                isEligibleToAutoSync
                    ? 'Cooldown elapsed: Next interval will sync automatically'
                    : `In cooldown: Next automatic background sync in ${formattedCountdown}`
            ">
            <span
                class="h-1.5 w-1.5 rounded-full"
                :class="isEligibleToAutoSync ? 'animate-ping bg-lime-400' : 'bg-mist-600'" />
            <span class="text-[10px] font-medium text-mist-400">Auto:</span>
            <span class="font-bold">
                {{ isEligibleToAutoSync ? 'READY' : formattedCountdown }}
            </span>
        </div>

        <RouterLink
            v-if="syncHistory.length > 0 && route.path !== '/settings/sync-logs'"
            to="/settings/sync-logs"
            class="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1.5 text-xs transition"
            :class="
                latestSyncFailed
                    ? 'border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20'
                    : 'border-mist-800 bg-mist-800 text-mist-300 hover:bg-mist-700'
            "
            title="Open sync audit logs">
            <ListCheck />
        </RouterLink>
    </div>
</template>
