<script setup lang="ts">
import { onMounted } from 'vue';
import { storeToRefs } from 'pinia';
import { Bed, House, PenSquare, Plus, RulerDimensionLine, ShowerHead, Trash } from '@lucide/vue';
import { db } from '@/db';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { useModalStore } from '@/stores/useModalStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { useStagingStore } from '@/stores/useStagingStore';
import type { Property, PropertyId } from '@/types/property';
import { formatIDR } from '@/utils/money';
import { toast } from 'vue-toastflow';

import GoogleSyncButton from '@/components/GoogleSyncButton.vue';
import AppButton from '@/components/ui/AppButton.vue';
import PageTitle from '@/components/PageTitle.vue';
import CardTitle from '@/components/CardTitle.vue';
import PropertyDataBackup from '@/features/settings/PropertyDataBackup.vue';

const LOCAL_CACHE_KEYS: readonly string[] = [
    'app_global_last_sync',
    'app_gold_price',
    'app_gold_price_time',
    'app_gold_buyback_rates',
    'app_gold_buyback_tables',
];

const bookingStore = useBookingStore();
const financeStore = useFinanceStore();
const propertyStore = usePropertyStore();
const stagingStore = useStagingStore();
const modalStore = useModalStore();
const { bookings } = storeToRefs(bookingStore);
const { sortedProperties } = storeToRefs(propertyStore);
const { isAuthenticated, refreshAuthStatus } = useGoogleSheets();

onMounted(() => {
    refreshAuthStatus();
});

function handleAddProperty(): void {
    modalStore.openPropertyModal();
}
function handleEditProperty(property: Property): void {
    modalStore.openPropertyModal({ property });
}
async function handleDeleteProperty(id: PropertyId): Promise<void> {
    const confirmed = window.confirm(
        `Are you sure you want to delete property "${id}"? This will not delete associated bookings in Google Sheets.`
    );
    if (!confirmed) return;

    try {
        await db.properties.delete(id);
        await propertyStore.loadProperties();
        toast.success({
            title: 'Property Removed',
            description: `Property "${id}" removed from local database.`,
        });
    } catch (err) {
        toast.error({
            title: 'Delete Failed',
            description: err instanceof Error ? err.message : 'Database write error.',
        });
    }
}
async function handleClearBookings(): Promise<void> {
    const confirmed = window.confirm(
        'Are you sure you want to clear all local bookings? You can re-import them anytime from Google Sheets.'
    );
    if (!confirmed) return;

    await db.bookings.clear();
    await bookingStore.loadBookings();
    toast.success({
        title: 'Bookings Cleared',
        description: 'IndexedDB bookings table has been cleared.',
    });
}
async function handleClearFinance(): Promise<void> {
    const confirmed = window.confirm(
        'Are you sure you want to clear all local finance? You can re-import them anytime from Google Sheets.'
    );
    if (!confirmed) return;

    await financeStore.clearLocalFinanceData();
    toast.success({
        title: 'Finance Cleared',
        description: 'All local finance tables and in-memory state have been cleared.',
    });
}
async function handleWipeDatabase(): Promise<void> {
    const confirmed = window.confirm(
        'WARNING: This will erase ALL local properties, bookings, staging queue, and finance caches. This cannot be undone unless you have a JSON backup.'
    );
    if (!confirmed) return;

    await db.transaction('rw', [db.bookings, db.properties, db.stagedBookings], async () => {
        await Promise.all([db.bookings.clear(), db.properties.clear(), db.stagedBookings.clear()]);
    });

    await Promise.all([
        bookingStore.loadBookings(),
        propertyStore.loadProperties(),
        financeStore.clearLocalFinanceData(),
    ]);
    stagingStore.stagedBookings = [];

    for (let i = 0; i < LOCAL_CACHE_KEYS.length; i++) {
        const key = LOCAL_CACHE_KEYS[i];
        if (key) localStorage.removeItem(key);
    }

    toast.warning({
        title: 'Database Wiped',
        description: 'All local IndexedDB tables and sync caches have been erased.',
    });
}
</script>

<template>
    <div class="h-full space-y-4 overflow-y-auto p-4">
        <PageTitle>
            <template #title>Settings</template>
            <template #subtitle>
                System integrations, property configurations and database storage
            </template>
        </PageTitle>

        <div class="rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md">
            <div class="flex items-center justify-between">
                <div class="flex items-center gap-3">
                    <span
                        class="h-3 w-3 shrink-0 rounded-full"
                        :class="isAuthenticated ? 'animate-pulse bg-lime-400' : 'bg-amber-400'" />
                    <div>
                        <h4 class="text-xs font-semibold">
                            {{
                                isAuthenticated
                                    ? 'OAuth Token Active'
                                    : 'Not Connected / Token Expired'
                            }}
                        </h4>
                        <p class="text-[11px] text-mist-500">
                            {{
                                isAuthenticated
                                    ? 'Valid Google Sheets API session stored locally.'
                                    : 'Connect to allow importing and writing to Google Sheets.'
                            }}
                        </p>
                    </div>
                </div>

                <GoogleSyncButton scope="all" />
            </div>
        </div>

        <div class="flex flex-col">
            <div class="flex items-center justify-between">
                <CardTitle>
                    <template #title>Property Roster</template>
                    <template #subtitle>
                        Configure physical rental units and baseline pricing
                    </template>
                </CardTitle>
                <AppButton
                    label="Add Property"
                    @click="handleAddProperty">
                    <template #icon>
                        <Plus :stroke-width="3" />
                    </template>
                </AppButton>
            </div>

            <div class="overflow-hidden rounded-md border border-mist-800 bg-mist-900 shadow-md">
                <div
                    v-if="sortedProperties.length === 0"
                    class="flex flex-col items-center justify-center p-8 text-xs text-mist-400">
                    <House
                        :size="24"
                        class="mb-1 text-mist-600" />
                    <p>No properties registered yet. Click "Add Property" to begin.</p>
                </div>
                <table
                    v-else
                    class="w-full table-fixed text-left text-sm text-mist-300">
                    <thead
                        class="border-b border-mist-800 bg-mist-950/50 text-xs font-semibold text-mist-400 uppercase">
                        <tr>
                            <th class="w-32 px-4 py-2.5">ID</th>
                            <th class="px-4 py-2.5">Name</th>
                            <th class="w-40 px-4 py-2.5 text-right">Base Rate</th>
                            <th class="w-48 px-4 py-2.5 text-center">Specs</th>
                            <th class="w-28 px-4 py-2.5 text-center">Status</th>
                            <th class="w-24 px-4 py-2.5 text-right">Actions</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-mist-800/60">
                        <tr
                            v-for="p in sortedProperties"
                            :key="p.id"
                            class="transition hover:bg-mist-800/30">
                            <td class="truncate px-4 py-3 font-mono text-xs text-lime-400">
                                {{ p.id }}
                            </td>
                            <td class="truncate px-4 py-3 font-medium">
                                <div>{{ p.name }}</div>
                                <div class="truncate text-[11px] text-mist-500">
                                    {{ p.address }}
                                </div>
                            </td>
                            <td class="px-4 py-3 text-right font-mono text-xs">
                                {{ formatIDR(p.price) }}
                            </td>
                            <td class="px-4 py-3 text-center text-xs text-mist-400">
                                <div class="inline-flex items-center justify-center gap-1">
                                    <Bed class="text-mist-500" />
                                    {{ p.bedrooms }} &bull;
                                    <ShowerHead
                                        :size="16"
                                        class="text-mist-500" />
                                    {{ p.bathrooms }} &bull;
                                    <RulerDimensionLine class="text-mist-500" />
                                    {{ p.plotSize }}m²
                                </div>
                            </td>
                            <td class="px-4 py-3 text-center">
                                <span
                                    class="rounded px-2 py-0.5 text-[10px] font-semibold uppercase"
                                    :class="
                                        p.available
                                            ? 'border border-lime-500/20 bg-lime-500/10 text-lime-400'
                                            : 'bg-mist-800 text-mist-400'
                                    ">
                                    {{ p.available ? 'Active' : 'Draft' }}
                                </span>
                            </td>
                            <td class="px-4 py-3 text-right">
                                <div class="flex items-center justify-end">
                                    <AppButton
                                        variant="icon"
                                        @click="handleEditProperty(p)">
                                        <template #icon>
                                            <PenSquare />
                                        </template>
                                    </AppButton>
                                    <span class="text-mist-700">|</span>
                                    <AppButton
                                        variant="icon"
                                        color="rose"
                                        @click="handleDeleteProperty(p.id)">
                                        <template #icon>
                                            <Trash />
                                        </template>
                                    </AppButton>
                                </div>
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>

            <PropertyDataBackup class="mt-4" />
        </div>

        <div class="flex flex-col">
            <CardTitle>
                <template #title>Database Storage &amp; Cache</template>
                <template #subtitle>Manage client-side IndexedDB records</template>
            </CardTitle>
            <div class="space-y-4 rounded-md border border-rose-500/20 bg-mist-900 p-4 shadow-md">
                <div class="flex items-center justify-between">
                    <div>
                        <h4 class="text-xs font-semibold text-mist-200">Local Bookings Cache</h4>
                        <p class="text-[11px] text-mist-500">
                            Currently storing
                            <span class="text-white">{{ bookings.length }}</span> reservations in
                            local Dexie database.
                        </p>
                    </div>
                    <button
                        type="button"
                        class="cursor-pointer rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20"
                        @click="handleClearBookings">
                        Clear Bookings Cache
                    </button>
                </div>
                <div class="flex items-center justify-between">
                    <div>
                        <h4 class="text-xs font-semibold text-mist-200">Local Finance Cache</h4>
                        <p class="text-[11px] text-mist-500">
                            Permanently purges finances from IndexedDB storage.
                        </p>
                    </div>
                    <button
                        type="button"
                        class="cursor-pointer rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20"
                        @click="handleClearFinance">
                        Clear Finance Cache
                    </button>
                </div>

                <div class="flex items-center justify-between border-t border-mist-800/60 pt-3">
                    <div>
                        <h4 class="text-xs font-semibold text-rose-400">Hard Reset Database</h4>
                        <p class="text-[11px] text-mist-500">
                            Permanently purges all local properties, bookings, finances, and sync
                            caches.
                        </p>
                    </div>
                    <button
                        type="button"
                        class="cursor-pointer rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-500"
                        @click="handleWipeDatabase">
                        Purge All Data
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>
