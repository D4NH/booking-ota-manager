<script setup lang="ts">
import { ref, computed, watch, watchEffect } from 'vue';
import { useRoute, RouterLink } from 'vue-router';
import { storeToRefs } from 'pinia';
import {
    BookCheck,
    CalendarDays,
    Table,
    Houses,
    ChevronDown,
    HandCoins,
    Settings,
    Users,
    Landmark,
    Copyright,
    ChevronRight,
    ListCheck,
} from '@lucide/vue';
import { useStorage, useWindowSize } from '@vueuse/core';
import { useBookingSync } from '@/composables/useBookingSync';
import { getPropertyStyle } from '@/config/properties';
import { useBookingStore } from '@/stores/useBookingStore';
import { useModalStore } from '@/stores/useModalStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { useStagingStore } from '@/stores/useStagingStore';
import type { Booking, StagedBooking } from '@/types/booking';
import type { NavItem } from '@/types/navigation';
import { getCurrentDate, parseISODate } from '@/utils/date';
import { calculateOwnerPayout, hasOwnerPayoutForBooking } from '@/utils/finance';

import SyncSection from '@/components/SyncSection.vue';
import NotificationsDrawer from '@/components/NotificationsDrawer.vue';
import ReviewBookingModal from '@/features/bookings/ReviewBookingModal.vue';

const navLinks: readonly NavItem[] = [
    { name: 'Dashboard', path: '/', icon: Table },
    { name: 'Bookings', path: '/bookings', icon: BookCheck },
    { name: 'Calendar', path: '/calendar', icon: CalendarDays },
] as const;

const currentYear = new Date().getFullYear();
const stagingSpreadsheetId = (import.meta.env.VITE_STAGING_SPREADSHEET_ID as string) || '';

const bookingStore = useBookingStore();
const { bookings } = storeToRefs(bookingStore);
const financeStore = useFinanceStore();
const modalStore = useModalStore();
const propertyStore = usePropertyStore();
const { sortedProperties } = storeToRefs(propertyStore);
const route = useRoute();
const { markBookingComplete } = useBookingSync();
const isSidebarOpen = useStorage<boolean>('sidebar-open', true);
const stagingStore = useStagingStore();
const { stagedBookings, pendingCount } = storeToRefs(stagingStore);
const { width } = useWindowSize();

const activeStagedBooking = ref<StagedBooking | null>(null);
const isFinanceOpen = ref<boolean>(false);
const isNotificationOpen = ref<boolean>(false);
const isPropertiesOpen = ref<boolean>(false);
const isReviewModalOpen = ref<boolean>(false);
const isSettingsOpen = ref<boolean>(false);

const pendingPayments = computed<{
    whatsappPayments: Booking[];
    bookingPayouts: Booking[];
    notificationsCount: number;
}>(() => {
    const todayStr = getCurrentDate();

    const isWithinWindow = (checkIn: string): boolean => {
        if (!checkIn) return false;
        const dueDate = parseISODate(checkIn);
        dueDate.setDate(dueDate.getDate() - 1);
        return todayStr >= getCurrentDate(dueDate);
    };

    const whatsappPayments = bookings.value.filter(
        (b) =>
            b.listing === 'Whatsapp' &&
            b.status === 'Waiting for payment' &&
            isWithinWindow(b.checkIn)
    );
    const bookingPayouts = bookings.value.filter((b) => b.status === 'Waiting for payout');

    return {
        whatsappPayments,
        bookingPayouts,
        notificationsCount: whatsappPayments.length + bookingPayouts.length,
    };
});
const totalNotificationsCount = computed<number>(() => {
    const paymentsCount = Number(pendingPayments.value?.notificationsCount) || 0;
    const stagedCount = Number(pendingCount.value) || 0;
    return paymentsCount + stagedCount;
});
const hasNotifications = computed<boolean>(() => totalNotificationsCount.value > 0);

watch(
    () => route.path,
    (newPath: string) => {
        isPropertiesOpen.value = newPath.startsWith('/properties');
        isFinanceOpen.value = newPath.startsWith('/finance');
        isSettingsOpen.value = newPath.startsWith('/settings');
    },
    { immediate: true }
);
watch(hasNotifications, (hasAny) => {
    if (!hasAny) {
        isNotificationOpen.value = false;
    }
});

watchEffect(() => {
    isSidebarOpen.value = width.value > 600;
});

function handleEditBooking(booking: Booking): void {
    modalStore.openBookingModal({ booking });
}
async function handleInstantComplete(booking: Booking): Promise<void> {
    const ownerAmount = booking.ownerPayout ?? calculateOwnerPayout(booking.payout);
    if (
        booking.listing === 'Unavailable' ||
        ownerAmount <= 0 ||
        hasOwnerPayoutForBooking(financeStore.sheetPropertyFinances, booking.bookingId)
    ) {
        await markBookingComplete(booking);
        return;
    }

    modalStore.openTransferModal(
        {
            sourcePropertyId: booking.propertyId,
            targetAccount: 'Split',
            amount: ownerAmount,
            date: getCurrentDate(),
            notes: booking.bookingId,
        },
        booking
    );
}
function isLinkActive(path: string): boolean {
    if (path === '/') return route.path === '/';
    return route.path.startsWith(path);
}
function toggleSidebar(): void {
    isSidebarOpen.value = !isSidebarOpen.value;
    isNotificationOpen.value = false;
    isPropertiesOpen.value = false;
    isFinanceOpen.value = false;
    isSettingsOpen.value = false;
}
function toggleNotifications(): void {
    isNotificationOpen.value = !isNotificationOpen.value;
}
function handleOpenStaging(stagedItem?: StagedBooking): void {
    if (stagedItem) {
        activeStagedBooking.value = stagedItem;
        isReviewModalOpen.value = true;
    }
}
</script>

<template>
    <aside
        :class="[
            'relative flex shrink-0 flex-col border-r border-white/10 bg-zinc-900 transition-[width] duration-200 ease-in-out',
            isSidebarOpen ? 'w-60' : 'w-16',
        ]">
        <div class="flex h-14 items-center overflow-hidden border-b border-white/10 px-4">
            <div class="flex items-center gap-3">
                <img
                    class="h-8 w-8 shrink-0 rounded-md object-cover"
                    src="/images/maihouse_logo.jpg"
                    alt="Mai House" />
                <span
                    class="overflow-hidden font-semibold text-nowrap transition-opacity duration-200 ease-in-out"
                    :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                    Mai House
                </span>
            </div>
        </div>

        <nav class="flex-1 space-y-2 overflow-x-hidden overflow-y-auto p-3">
            <RouterLink
                v-for="link in navLinks"
                :key="link.name"
                :to="link.path"
                class="flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors duration-150 hover:bg-zinc-800/50 hover:text-zinc-200"
                :class="[
                    isLinkActive(link.path)
                        ? 'bg-zinc-800 font-semibold text-lime-400'
                        : 'text-zinc-400 hover:bg-zinc-800/60',
                ]">
                <component
                    :is="link.icon"
                    class="shrink-0 text-center"
                    :size="20" />
                <span
                    class="overflow-hidden text-nowrap transition-opacity duration-200 ease-in-out"
                    :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                    {{ link.name }}
                </span>
            </RouterLink>

            <!-- Properties -->
            <div>
                <div
                    class="group flex items-center justify-between rounded-md text-sm font-medium transition-colors duration-150"
                    :class="[
                        isLinkActive('/properties')
                            ? 'bg-zinc-800/80 hover:bg-zinc-800/50 hover:text-zinc-200'
                            : 'text-zinc-400 hover:bg-zinc-800/50',
                    ]">
                    <RouterLink
                        to="/properties"
                        class="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 group-hover:text-zinc-200"
                        :class="{
                            'font-semibold text-lime-400': isLinkActive('/properties'),
                        }">
                        <Houses
                            class="shrink-0 text-center"
                            :size="20" />
                        <span
                            class="overflow-hidden text-nowrap transition-opacity duration-200 ease-in-out"
                            :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                            Properties
                        </span>
                    </RouterLink>
                    <button
                        type="button"
                        class="cursor-pointer overflow-hidden p-1 text-zinc-500 transition-[max-width,opacity,colors] duration-200 ease-in-out hover:text-zinc-200"
                        :class="
                            isSidebarOpen
                                ? 'max-w-6 opacity-100'
                                : 'pointer-events-none max-w-0 opacity-0'
                        "
                        @click.stop.prevent="isPropertiesOpen = !isPropertiesOpen">
                        <ChevronDown
                            class="transition-transform duration-200 ease-in-out"
                            :size="16"
                            :class="{ 'rotate-180': isPropertiesOpen }" />
                    </button>
                </div>
                <div
                    class="grid transition-[grid-template-rows,opacity] duration-200 ease-in-out"
                    :class="
                        isSidebarOpen && isPropertiesOpen
                            ? 'grid-rows-[1fr] opacity-100'
                            : 'grid-rows-[0fr] opacity-0'
                    ">
                    <div class="overflow-hidden">
                        <div class="my-1 ml-4 space-y-1 border-l border-white/10 pl-3.5">
                            <RouterLink
                                v-for="prop in sortedProperties"
                                :key="prop.id"
                                :to="{ name: 'property-detail', params: { id: prop.id } }"
                                class="-ml-2 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium shadow-sm transition-colors duration-150 hover:bg-zinc-800/50 hover:text-zinc-200"
                                :class="[
                                    route.path === `/properties/${prop.id}`
                                        ? 'font-semibold text-lime-400'
                                        : 'text-zinc-400',
                                ]">
                                <span
                                    class="h-1.5 w-1.5 shrink-0 rounded-full"
                                    :class="getPropertyStyle(prop.id, true)" />
                                <span class="truncate capitalize">
                                    {{ prop.id }}
                                </span>
                            </RouterLink>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Finance -->
            <div>
                <div
                    class="group flex items-center justify-between rounded-md text-sm font-medium transition-colors duration-150"
                    :class="[
                        isLinkActive('/finance')
                            ? 'bg-zinc-800/80 hover:bg-zinc-800/50 hover:text-zinc-200'
                            : 'text-zinc-400 hover:bg-zinc-800/50',
                    ]">
                    <RouterLink
                        to="/finance"
                        class="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 group-hover:text-zinc-200"
                        :class="{
                            'font-semibold text-lime-400': isLinkActive('/finance'),
                        }">
                        <HandCoins
                            class="shrink-0 text-center"
                            :size="20" />
                        <span
                            class="overflow-hidden text-nowrap transition-opacity duration-200 ease-in-out"
                            :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                            Finance
                        </span>
                    </RouterLink>
                    <button
                        type="button"
                        class="cursor-pointer overflow-hidden p-1 text-zinc-500 transition-[max-width,opacity,colors] duration-200 ease-in-out hover:text-zinc-200"
                        :class="
                            isSidebarOpen
                                ? 'max-w-6 opacity-100'
                                : 'pointer-events-none max-w-0 opacity-0'
                        "
                        @click.stop.prevent="isFinanceOpen = !isFinanceOpen">
                        <ChevronDown
                            class="transition-transform duration-200 ease-in-out"
                            :size="16"
                            :class="{ 'rotate-180': isFinanceOpen }" />
                    </button>
                </div>
                <div
                    class="grid transition-[grid-template-rows,opacity] duration-200 ease-in-out"
                    :class="
                        isSidebarOpen && isFinanceOpen
                            ? 'grid-rows-[1fr] opacity-100'
                            : 'grid-rows-[0fr] opacity-0'
                    ">
                    <div class="overflow-hidden">
                        <div class="my-1 ml-4 space-y-1 border-l border-white/10 pl-3.5">
                            <RouterLink
                                to="/finance/property?property=piyungan"
                                class="-ml-3 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium shadow-sm transition-colors duration-150 hover:bg-zinc-800/50 hover:text-zinc-200"
                                :class="[
                                    route.path === `/finance/property`
                                        ? 'font-semibold text-lime-400'
                                        : 'text-zinc-400',
                                ]">
                                <Landmark
                                    class="shrink-0 text-center"
                                    :size="20" />
                                <span class="truncate capitalize">Properties</span>
                            </RouterLink>
                            <RouterLink
                                :to="{ name: 'finance-personal' }"
                                class="-ml-3 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium shadow-sm transition-colors duration-150 hover:bg-zinc-800/50 hover:text-zinc-200"
                                :class="[
                                    route.path === `/finance/personal`
                                        ? 'font-semibold text-lime-400'
                                        : 'text-zinc-400',
                                ]">
                                <Users
                                    class="shrink-0 text-center"
                                    :size="20" />
                                <span class="truncate capitalize">Personal</span>
                            </RouterLink>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Settings -->
            <div>
                <div
                    class="group flex items-center justify-between rounded-md text-sm font-medium transition-colors duration-150"
                    :class="[
                        isLinkActive('/settings')
                            ? 'bg-zinc-800/80 hover:bg-zinc-800/50 hover:text-zinc-200'
                            : 'text-zinc-400 hover:bg-zinc-800/50',
                    ]">
                    <RouterLink
                        to="/settings"
                        class="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 group-hover:text-zinc-200"
                        :class="{ 'font-semibold text-lime-400': isLinkActive('/settings') }">
                        <Settings
                            class="shrink-0 text-center"
                            :size="20" />
                        <span
                            class="overflow-hidden text-nowrap transition-opacity duration-200 ease-in-out"
                            :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                            Settings
                        </span>
                    </RouterLink>
                    <button
                        type="button"
                        class="cursor-pointer overflow-hidden p-1 text-zinc-500 transition-[max-width,opacity,colors] duration-200 ease-in-out hover:text-zinc-200"
                        :class="
                            isSidebarOpen
                                ? 'max-w-6 opacity-100'
                                : 'pointer-events-none max-w-0 opacity-0'
                        "
                        @click.stop.prevent="isSettingsOpen = !isSettingsOpen">
                        <ChevronDown
                            class="transition-transform duration-200 ease-in-out"
                            :size="16"
                            :class="{ 'rotate-180': isSettingsOpen }" />
                    </button>
                </div>
                <div
                    class="grid transition-[grid-template-rows,opacity] duration-200 ease-in-out"
                    :class="
                        isSidebarOpen && isSettingsOpen
                            ? 'grid-rows-[1fr] opacity-100'
                            : 'grid-rows-[0fr] opacity-0'
                    ">
                    <div class="overflow-hidden">
                        <div class="my-1 ml-4 space-y-1 border-l border-white/10 pl-3.5">
                            <RouterLink
                                to="/settings/sync-logs"
                                class="-ml-3 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium shadow-sm transition-colors duration-150 hover:bg-zinc-800/50 hover:text-zinc-200"
                                :class="[
                                    route.path === `/settings/sync-logs`
                                        ? 'font-semibold text-lime-400'
                                        : 'text-zinc-400',
                                ]">
                                <ListCheck
                                    class="shrink-0 text-center"
                                    :size="20" />
                                <span class="truncate capitalize">Sync Logs</span>
                            </RouterLink>
                        </div>
                    </div>
                </div>
            </div>
        </nav>

        <SyncSection :is-sidebar-open="isSidebarOpen" />
        <NotificationsDrawer
            v-if="hasNotifications"
            :is-menu-open="isNotificationOpen"
            :is-sidebar-open="isSidebarOpen"
            :pending-payments="pendingPayments.whatsappPayments"
            :pending-payouts="pendingPayments.bookingPayouts"
            :staged-bookings="stagedBookings"
            @open-staging="handleOpenStaging"
            @toggle="toggleNotifications"
            @edit="handleEditBooking"
            @mark-complete="handleInstantComplete" />

        <div class="overflow-hidden border-t border-white/10 p-3">
            <div class="flex items-center gap-3 px-2.5 py-1 text-xs text-zinc-500">
                <Copyright
                    class="shrink-0"
                    :size="14" />
                <span
                    class="overflow-hidden text-nowrap transition-opacity duration-200 ease-in-out"
                    :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                    {{ currentYear }} - Danh Nguyen
                </span>
            </div>
        </div>

        <button
            type="button"
            class="absolute -right-3 bottom-3 z-30 flex h-6 w-6 cursor-pointer items-center justify-center rounded-md border border-white/10 bg-zinc-800 text-xs text-zinc-300 shadow-md transition-colors duration-150 hover:bg-zinc-700 hover:text-zinc-100"
            :title="isSidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'"
            @click="toggleSidebar">
            <ChevronRight
                class="transition-transform duration-200 ease-in-out"
                :class="{ 'rotate-180': isSidebarOpen }"
                :size="12" />
        </button>

        <ReviewBookingModal
            v-model="isReviewModalOpen"
            :booking="activeStagedBooking"
            :staging-spreadsheet-id="stagingSpreadsheetId" />
    </aside>
</template>
