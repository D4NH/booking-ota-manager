<script setup lang="ts">
import { computed } from 'vue';
import { Bell, CircleCheck, ClipboardCheck, SquarePen } from '@lucide/vue';
import { getPropertyStyle } from '@/config/properties';
import type { Booking, StagedBooking } from '@/types/booking';
import { formatDate } from '@/utils/date';
import { formatIDR } from '@/utils/money';
import { pluralize } from '@/utils/pluralize';

import AppButton from '@/components/ui/AppButton.vue';

interface Props {
    isMenuOpen: boolean;
    isSidebarOpen?: boolean;
    pendingPayments?: Booking[];
    pendingPayouts?: Booking[];
    stagedBookings?: StagedBooking[];
}

const {
    isMenuOpen,
    isSidebarOpen = false,
    pendingPayments = [],
    pendingPayouts = [],
    stagedBookings = [],
} = defineProps<Props>();
const emit = defineEmits<{
    toggle: [];
    'mark-complete': [booking: Booking];
    edit: [booking: Booking];
    'open-staging': [booking?: StagedBooking];
}>();

const sortedStagedBookings = computed<StagedBooking[]>(() => sortByCheckInDesc(stagedBookings));
const sortedPendingPayments = computed<Booking[]>(() => sortByCheckInDesc(pendingPayments));
const sortedPendingPayouts = computed<Booking[]>(() => sortByCheckInDesc(pendingPayouts));
const totalCount = computed<number>(
    () =>
        sortedPendingPayments.value.length +
        sortedPendingPayouts.value.length +
        sortedStagedBookings.value.length
);

function sortByCheckInDesc<T extends { checkIn: string; checkOut?: string; bookingId?: string }>(
    list: readonly T[]
): T[] {
    return [...list].sort((a, b) => {
        const dateDiff = (b.checkIn || '').localeCompare(a.checkIn || '');
        if (dateDiff !== 0) return dateDiff;

        const outDiff = (b.checkOut || '').localeCompare(a.checkOut || '');
        if (outDiff !== 0) return outDiff;

        return (b.bookingId || '').localeCompare(a.bookingId || '');
    });
}
function handleToggle(): void {
    emit('toggle');
}
function handleOpenStaging(staged?: StagedBooking): void {
    emit('open-staging', staged);
}
function handleEdit(b: Booking): void {
    emit('edit', b);
}
function handleMarkComplete(b: Booking): void {
    emit('mark-complete', b);
}
</script>

<template>
    <div class="overflow-hidden border-t border-white/10 bg-zinc-900 select-none">
        <div
            class="bg-zinc-950/50 p-3"
            :class="{ 'cursor-pointer': isSidebarOpen }"
            @click="handleToggle">
            <div
                class="flex items-center justify-between transition-[padding-inline] duration-200 ease-in-out"
                :class="isSidebarOpen ? 'px-0' : 'px-3'">
                <div class="flex items-center gap-3">
                    <Bell
                        class="shrink-0 text-zinc-400"
                        :size="20" />
                    <span
                        class="overflow-hidden text-sm font-semibold text-nowrap transition-opacity duration-200 ease-in-out"
                        :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                        Notifications
                    </span>
                </div>
                <span
                    v-if="totalCount > 0"
                    class="overflow-hidden rounded-xs bg-lime-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-lime-400 transition-opacity duration-200 ease-in-out"
                    :class="isSidebarOpen ? 'opacity-100' : 'opacity-0'">
                    {{ totalCount }}
                </span>
            </div>
        </div>

        <div
            class="grid transition-[grid-template-rows,opacity] duration-200 ease-in-out"
            :class="
                isMenuOpen && isSidebarOpen
                    ? 'grid-rows-[1fr] opacity-100'
                    : 'grid-rows-[0fr] opacity-0'
            ">
            <div class="overflow-hidden">
                <div class="max-h-[70vh] space-y-1 divide-y divide-zinc-800 overflow-y-auto p-2">
                    <div
                        v-if="totalCount === 0"
                        class="space-y-1 py-10 text-center text-xs text-zinc-500">
                        <p class="inline-flex items-center gap-1 font-medium text-zinc-400">
                            <CircleCheck class="text-lime-500/40" />All caught up!
                        </p>
                        <p>No incoming bookings, pending payments, or unsettled payouts.</p>
                    </div>
                    <div
                        v-for="staged in sortedStagedBookings"
                        :key="'staged-' + (staged.id || staged.bookingId)"
                        class="group cursor-pointer rounded-xs border-b-0 border-l-2 border-l-purple-500 p-3 hover:bg-zinc-800/40"
                        @click.stop="handleOpenStaging(staged)">
                        <div class="mb-1.5 flex items-center justify-between gap-2">
                            <span
                                class="flex items-center gap-1.5 text-[11px] font-semibold text-purple-400">
                                <span
                                    class="h-1.5 w-1.5 animate-pulse rounded-full bg-purple-400" />
                                New Booking
                            </span>
                            <span
                                class="py-0.2 rounded-md px-1.5 text-[10px] font-semibold capitalize"
                                :class="getPropertyStyle(staged.propertyId)">
                                {{ staged.propertyId }}
                            </span>
                        </div>
                        <div class="flex flex-col items-start justify-between gap-1">
                            <p class="text-sm leading-tight font-semibold">
                                {{ staged.guestName }}
                            </p>
                            <p class="font-mono text-xs text-zinc-400">
                                {{
                                    formatDate(staged.checkIn, {
                                        shortWeekday: true,
                                        shortMonth: true,
                                    })
                                }}
                                &bull; {{ pluralize(staged.nights, 'night') }}
                            </p>
                            <p class="text-xs text-zinc-400">
                                {{ staged.listing }} &bull;
                                <span class="font-mono text-zinc-500">{{ staged.bookingId }}</span>
                            </p>
                        </div>
                        <div
                            class="mt-2.5 flex items-center justify-between border-t border-zinc-800 pt-2">
                            <span class="shrink-0 font-mono text-xs font-bold text-zinc-200">
                                {{ formatIDR(staged.payout) }}
                            </span>
                            <div class="flex items-center gap-1.5 text-xs text-zinc-300">
                                <SquarePen />
                                <span>Review</span>
                            </div>
                        </div>
                    </div>
                    <div
                        v-for="b in sortedPendingPayments"
                        :key="'payment-' + (b.id || b.bookingId)"
                        class="group cursor-pointer rounded-xs border-b-0 border-l-2 border-l-amber-500 p-3 hover:bg-zinc-800/40"
                        @click.stop="handleEdit(b)">
                        <div class="mb-1.5 flex items-center justify-between gap-2">
                            <span
                                class="flex items-center gap-1.5 text-[11px] font-semibold text-amber-400">
                                Payment Pending
                            </span>
                            <span
                                class="py-0.2 rounded-md px-1.5 text-[10px] font-semibold capitalize"
                                :class="getPropertyStyle(b.propertyId)">
                                {{ b.propertyId }}
                            </span>
                        </div>
                        <div class="flex flex-col items-start justify-between gap-1">
                            <p class="text-sm leading-tight font-semibold">
                                {{ b.guestName }}
                            </p>
                            <p class="font-mono text-xs text-zinc-400">
                                {{
                                    formatDate(b.checkIn, { shortWeekday: true, shortMonth: true })
                                }}
                                &bull;
                                {{ pluralize(b.nights, 'night') }}
                            </p>
                            <p class="text-xs text-zinc-400">
                                {{ b.listing }}
                            </p>
                        </div>
                        <div
                            class="mt-2.5 flex items-center justify-between border-t border-zinc-800 pt-2">
                            <span class="shrink-0 font-mono text-xs font-semibold">
                                {{ formatIDR(b.payout) }}
                            </span>
                            <div class="flex items-center gap-1.5 text-xs text-zinc-300">
                                <SquarePen />
                                <span>Review</span>
                            </div>
                        </div>
                    </div>
                    <div
                        v-for="b in sortedPendingPayouts"
                        :key="'payout-' + (b.id || b.bookingId)"
                        class="group rounded-xs border-b-0 border-l-2 border-l-sky-500 p-3 hover:bg-zinc-800/40">
                        <div class="mb-1.5 flex items-center justify-between gap-2">
                            <span
                                class="flex items-center gap-1.5 text-[11px] font-semibold text-sky-400">
                                Payout Pending
                            </span>
                            <span
                                class="py-0.2 rounded-md px-1.5 text-[10px] font-semibold capitalize"
                                :class="getPropertyStyle(b.propertyId)">
                                {{ b.propertyId }}
                            </span>
                        </div>
                        <div class="flex flex-col items-start justify-between gap-1">
                            <p class="text-sm leading-tight font-semibold">
                                {{ b.guestName }}
                            </p>
                            <p class="font-mono text-xs text-zinc-400">
                                {{
                                    formatDate(b.checkIn, { shortWeekday: true, shortMonth: true })
                                }}
                                &bull;
                                {{ pluralize(b.nights, 'night') }}
                            </p>
                            <p class="text-xs text-zinc-400">
                                {{ b.listing }}
                            </p>
                        </div>
                        <div
                            class="mt-2.5 flex items-center justify-between gap-2 border-t border-zinc-800 pt-1">
                            <div class="group/payout relative shrink-0">
                                <span class="font-mono text-xs font-semibold text-zinc-200">
                                    {{ formatIDR(b.payout) }}
                                </span>
                                <div
                                    class="pointer-events-none invisible absolute bottom-full left-0 z-50 mb-2 w-52 opacity-0 transition-opacity duration-150 group-hover/payout:pointer-events-auto group-hover/payout:visible group-hover/payout:opacity-100">
                                    <div
                                        class="rounded-md border border-white/10 bg-zinc-900 p-2.5 text-xs shadow-md">
                                        <div>
                                            <span class="mb-1 block font-semibold text-zinc-200">
                                                {{ b.guestName }}
                                            </span>
                                            <span class="text-xs text-zinc-400">
                                                {{
                                                    formatDate(b.checkIn, {
                                                        shortWeekday: true,
                                                        shortMonth: true,
                                                    })
                                                }}
                                                &rarr;
                                                {{
                                                    formatDate(b.checkOut, {
                                                        shortWeekday: true,
                                                        shortMonth: true,
                                                    })
                                                }}
                                            </span>
                                        </div>
                                        <div
                                            v-if="b.notes"
                                            class="mt-1.5 border-t border-zinc-800 pt-1.5 text-xs text-zinc-300">
                                            {{ b.notes }}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            <div class="-mr-1.5 flex items-center">
                                <AppButton
                                    variant="icon"
                                    @click="handleEdit(b)">
                                    <template #icon>
                                        <SquarePen />
                                    </template>
                                </AppButton>
                                <span class="text-zinc-700">|</span>

                                <div class="group/popover relative inline-block">
                                    <AppButton
                                        color="lime"
                                        variant="icon"
                                        @click="handleMarkComplete(b)">
                                        <template #icon>
                                            <ClipboardCheck />
                                        </template>
                                    </AppButton>

                                    <div
                                        class="pointer-events-none invisible absolute right-0 bottom-full z-30 mb-2.5 w-44 rounded-md border border-zinc-700/60 bg-[#161b1d] p-3 text-left text-[11px] opacity-0 shadow-xl transition-all duration-150 group-focus-within/popover:pointer-events-auto group-focus-within/popover:visible group-focus-within/popover:opacity-100 group-hover/popover:pointer-events-auto group-hover/popover:visible group-hover/popover:opacity-100">
                                        <p class="font-semibold text-zinc-100">Mark Complete</p>
                                        <p class="mt-1 leading-relaxed text-zinc-400">
                                            Marks completed &amp; opens owner transfer.
                                        </p>
                                        <div
                                            class="absolute top-full right-2.5 -mt-1.5 h-3 w-3 rotate-45 border-r border-b border-zinc-700/60 bg-[#161b1d]" />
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
