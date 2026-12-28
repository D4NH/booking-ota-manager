<script setup lang="ts">
import { ref, onMounted, watch } from 'vue';
import { toast } from 'vue-toastflow';
import { CalendarCheck, ChevronDown, Inbox, ReceiptText, RefreshCw } from '@lucide/vue';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { useAppAutoSync } from '@/composables/useAppAutoSync';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useStagingStore } from '@/stores/useStagingStore';

interface Props {
    isSidebarOpen: boolean;
}

const { isSidebarOpen } = defineProps<Props>();

const { isAuthenticated, refreshAuthStatus, initAuth } = useGoogleSheets();
const { isSyncing: isMasterSyncing, formattedCountdown, syncAllData } = useAppAutoSync();
const { syncAllFinancialData } = useFinanceSync();
const stagingStore = useStagingStore();

const isMenuOpen = ref<boolean>(false);
const isSyncingBookings = ref<boolean>(false);
const isSyncingEmails = ref<boolean>(false);

watch(
    () => isSidebarOpen,
    (collapsed: boolean) => {
        if (collapsed) {
            isMenuOpen.value = false;
        }
    }
);

onMounted(() => {
    refreshAuthStatus();
});

async function handleAuthToggle(): Promise<void> {
    if (!isAuthenticated.value) {
        await initAuth('select_account').catch(() => null);
    }
}
async function handleMasterSync(): Promise<void> {
    if (!refreshAuthStatus()) {
        await initAuth('select_account').catch(() => null);
        if (!isAuthenticated.value) return;
    }

    await toast.loading(
        async () => {
            const res = await syncAllData({ force: true, silent: false, scope: 'all' });
            if (!res.success) {
                throw new Error('System sync was interrupted.');
            }
            return res;
        },
        {
            loading: {
                title: 'Syncing Entire System...',
                description: 'Updating bookings, financials, staging, and calendar blocks.',
            },
            success: (res) => ({
                title: 'System Synchronized',
                description: `Updated all systems (${res.totalImported} imported, ${res.totalUpdated} updated).`,
            }),
            error: (err: unknown) => ({
                title: 'Sync Interrupted',
                description:
                    err instanceof Error ? err.message : 'Failed to complete full system sync.',
            }),
        }
    );
}
async function handleSyncBookings(): Promise<void> {
    if (!refreshAuthStatus()) {
        await initAuth('select_account').catch(() => null);
        if (!isAuthenticated.value) return;
    }

    isSyncingBookings.value = true;
    try {
        await toast.loading(
            async () => {
                const res = await syncAllData({
                    force: true,
                    silent: false,
                    scope: 'bookings',
                });
                if (!res.success) {
                    throw new Error('Unable to synchronize multi-year booking sheets.');
                }
                return res;
            },
            {
                loading: {
                    title: 'Pulling Bookings...',
                    description: 'Syncing multi-year reservations via throttled queue.',
                },
                success: (res) => ({
                    title: 'Bookings Up to Date',
                    description: `Imported ${res.totalImported}, updated ${res.totalUpdated}, removed ${res.totalDeleted}.`,
                }),
                error: (err: unknown) => ({
                    title: 'Sync Failed',
                    description:
                        err instanceof Error ? err.message : 'Unable to fetch booking sheets.',
                }),
            }
        );
    } finally {
        isSyncingBookings.value = false;
    }
}
async function handleSyncFinancials(): Promise<void> {
    if (!refreshAuthStatus()) {
        await initAuth('select_account').catch(() => null);
        if (!isAuthenticated.value) return;
    }

    await syncAllFinancialData({ silent: false });
}
async function handleScanEmails(): Promise<void> {
    isSyncingEmails.value = true;
    try {
        await toast.loading(
            async () => {
                const { newEmailsCount } = await stagingStore.forceScrapeAndPoll();
                return newEmailsCount;
            },
            {
                loading: {
                    title: 'Scanning Gmail Inbox...',
                    description: 'Triggering remote Apps Script scraper for OTAs.',
                },
                success: (count: unknown) => ({
                    title: 'Email Scan Complete',
                    description:
                        Number(count) > 0
                            ? `Staged ${Number(count)} new booking(s) for review.`
                            : 'No new confirmation emails found.',
                }),
                error: (err: unknown) => ({
                    title: 'Scan Interrupted',
                    description:
                        err instanceof Error
                            ? err.message
                            : 'Failed to connect to email scraper webhook.',
                }),
            }
        );
    } finally {
        isSyncingEmails.value = false;
    }
}
</script>

<template>
    <div
        class="overflow-hidden border-t border-white/10 bg-zinc-950/40 p-3 text-nowrap text-zinc-200 select-none">
        <div
            class="flex items-center justify-between font-mono text-xs text-zinc-400 transition-[padding-inline] duration-200 ease-in-out"
            :class="isSidebarOpen ? 'px-0' : 'px-3'">
            <button
                type="button"
                class="flex cursor-pointer items-center gap-1 hover:text-zinc-200"
                :title="
                    isAuthenticated ? 'Connected to Google API' : 'Click to authorize Google API'
                "
                @click="handleAuthToggle">
                <span class="flex w-5 shrink-0 items-center justify-center">
                    <span
                        class="h-2 w-2 rounded-full"
                        :class="isAuthenticated ? 'bg-lime-400' : 'bg-rose-400'" />
                </span>
                <span
                    class="overflow-hidden transition-opacity duration-200 ease-in-out"
                    :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                    {{ isAuthenticated ? 'Google API' : 'Connect API' }}
                </span>
            </button>
            <span
                v-if="isAuthenticated"
                class="overflow-hidden text-xs text-zinc-500 transition-opacity duration-200 ease-in-out"
                :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                SWR: {{ formattedCountdown }}
            </span>
        </div>

        <div
            class="grid transition-[grid-template-rows,opacity,margin] duration-200 ease-in-out"
            :class="
                isSidebarOpen
                    ? 'mt-2 grid-rows-[1fr] opacity-100'
                    : 'mt-0 grid-rows-[0fr] opacity-0'
            ">
            <div class="overflow-hidden">
                <div class="flex items-center gap-1">
                    <button
                        type="button"
                        :disabled="isMasterSyncing"
                        class="bg-zinc-850 flex flex-1 cursor-pointer items-center justify-center gap-2 rounded border border-zinc-700 px-3 py-1.5 text-xs font-semibold transition-colors duration-150 hover:border-lime-500/40 hover:bg-zinc-800 disabled:opacity-50"
                        @click="handleMasterSync">
                        <RefreshCw
                            class="shrink-0 text-xs text-lime-400"
                            :class="{ 'animate-spin': isMasterSyncing }" />
                        <span class="text-nowrap">
                            {{ isMasterSyncing ? 'Syncing...' : 'Sync All' }}
                        </span>
                    </button>
                    <button
                        type="button"
                        class="bg-zinc-850 cursor-pointer rounded border border-zinc-700 px-2 py-1.5 text-xs text-zinc-400 transition-colors duration-150 hover:bg-zinc-800 hover:text-zinc-100"
                        @click="isMenuOpen = !isMenuOpen">
                        <ChevronDown
                            class="transition-transform duration-200 ease-in-out"
                            :class="{ 'rotate-180': !isMenuOpen }" />
                    </button>
                </div>

                <div
                    class="grid transition-[grid-template-rows,opacity] duration-200 ease-in-out"
                    :class="
                        isMenuOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
                    ">
                    <div class="overflow-hidden">
                        <div class="mt-2 space-y-1 font-mono text-xs">
                            <button
                                type="button"
                                :disabled="isSyncingBookings"
                                class="hover:bg-zinc-850 flex w-full cursor-pointer items-center justify-between rounded py-1.5 text-zinc-300 transition-colors duration-150 hover:text-lime-300 disabled:opacity-50"
                                @click="handleSyncBookings">
                                <span class="flex items-center gap-1.5">
                                    <CalendarCheck class="text-zinc-400" />
                                    <span>{{
                                        isSyncingBookings ? 'Syncing Bookings...' : 'Bookings'
                                    }}</span>
                                </span>
                            </button>
                            <button
                                type="button"
                                class="hover:bg-zinc-850 flex w-full cursor-pointer items-center justify-between rounded py-1.5 text-zinc-300 transition-colors duration-150 hover:text-lime-300"
                                @click="handleSyncFinancials">
                                <span class="flex items-center gap-1.5">
                                    <ReceiptText class="text-zinc-400" />
                                    <span>Financials</span>
                                </span>
                            </button>
                            <button
                                type="button"
                                :disabled="isSyncingEmails"
                                class="hover:bg-zinc-850 flex w-full cursor-pointer items-center justify-between rounded py-1.5 text-zinc-300 transition-colors duration-150 hover:text-lime-300 disabled:opacity-50"
                                @click="handleScanEmails">
                                <span class="flex items-center gap-1.5">
                                    <Inbox class="text-zinc-400" />
                                    <span>{{
                                        isSyncingEmails ? 'Scanning...' : 'Scan Gmail (OTAs)'
                                    }}</span>
                                </span>
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</template>
