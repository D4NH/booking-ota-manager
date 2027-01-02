<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ChevronLeft, ChevronRight, Plus } from '@lucide/vue';
import { DAYS_OF_WEEK, MONTH_NAMES } from '@/config/constants';
import { getPropertyStyle } from '@/config/properties';
import { getStatusStyle } from '@/config/status';
import { useCalendarGrid } from '@/composables/useCalendarGrid';
import { usePropertyDetails } from '@/composables/usePropertyDetails';
import { useModalStore } from '@/stores/useModalStore';
import type { Booking } from '@/types/booking';
import type { CalendarDay } from '@/types/calendar';
import type { PropertyId } from '@/types/property';
import { formatDate } from '@/utils/date';

import AppButton from '@/components/ui/AppButton.vue';
import PageTitle from '@/components/PageTitle.vue';
import PropertySelector from '@/components/PropertySelector.vue';

const route = useRoute();
const modalStore = useModalStore();

const selectedProperty = ref<PropertyId | 'all'>((route.params.id as PropertyId) || 'all');
const hoveredBookingId = ref<string | null>(null);

const { unitBookings } = usePropertyDetails(selectedProperty, {
    includeUnavailable: true,
});

const {
    isCurrentMonth,
    selectedMonth,
    selectedYear,
    calendarDays,
    yearOptions,
    getStaysForDate,
    multiDayStyling,
    prevMonth,
    nextMonth,
    goToToday,
    setMonth,
    setYear,
} = useCalendarGrid(unitBookings);

watch(
    () => route.params.id,
    (newId) => {
        selectedProperty.value = (newId as PropertyId) || 'all';
    }
);

function getBookingKey(booking: Booking): string {
    return booking.id || booking.bookingId;
}
function isFirstVisibleBlock(booking: Booking, dateStr: string, dayIndex: number): boolean {
    return booking.checkIn === dateStr || dayIndex === 0 || booking.nights === 1;
}
function isWeekContinuationBlock(booking: Booking, dateStr: string, dayIndex: number): boolean {
    return dayIndex > 0 && dayIndex % 7 === 0 && booking.checkIn !== dateStr;
}
function getPopoverPositionClass(dayIndex: number): string {
    const col = dayIndex % 7;
    const vertical = dayIndex < 7 ? 'top-full mt-1.5' : 'bottom-full mb-1.5';
    const horizontal = col === 0 ? 'left-0' : col === 6 ? 'right-0' : 'left-1/2 -translate-x-1/2';
    return `${vertical} ${horizontal}`;
}
function handleMonthChange(e: Event): void {
    setMonth(Number((e.target as HTMLSelectElement).value));
}
function handleYearChange(e: Event): void {
    setYear(Number((e.target as HTMLSelectElement).value));
}
function handleAddBooking(): void {
    modalStore.openBookingModal({ propertyId: selectedProperty.value });
}
function handleCellClick(day: CalendarDay): void {
    modalStore.openBookingModal({
        checkInDate: day.dateStr,
        propertyId: selectedProperty.value,
    });
}
function handleBookingClick(booking: Booking, event: Event): void {
    event.stopPropagation();
    modalStore.openBookingModal({ booking });
}
</script>

<template>
    <div class="flex h-full flex-col gap-4 overflow-hidden p-4 shadow-md">
        <PageTitle>
            <template #title>Calendar</template>
            <template #subtitle>Monthly schedule and room availability</template>

            <PropertySelector v-model="selectedProperty" />
        </PageTitle>

        <div
            class="flex shrink-0 items-center justify-between rounded-md border border-white/10 bg-zinc-900 p-4 shadow-md">
            <div class="flex items-center gap-2">
                <button
                    type="button"
                    :disabled="isCurrentMonth"
                    class="rounded-md border border-white/10 bg-zinc-800 px-3 py-2 text-xs text-zinc-300 shadow-sm transition-colors"
                    :class="[
                        isCurrentMonth
                            ? 'cursor-default bg-zinc-900 text-zinc-500'
                            : 'cursor-pointer hover:border-white/20',
                    ]"
                    @click="goToToday">
                    Today
                </button>
                <button
                    type="button"
                    class="cursor-pointer rounded-md border border-white/10 bg-zinc-800 px-3 py-2 text-xs text-zinc-300 shadow-sm transition-colors hover:border-white/20"
                    @click="prevMonth">
                    <ChevronLeft />
                </button>
                <button
                    type="button"
                    class="cursor-pointer rounded-md border border-white/10 bg-zinc-800 px-3 py-2 text-xs text-zinc-300 shadow-sm transition-colors hover:border-white/20"
                    @click="nextMonth">
                    <ChevronRight />
                </button>
            </div>
            <div class="flex items-center justify-center gap-2 font-semibold">
                <select
                    name="month-selector"
                    :value="selectedMonth"
                    class="w-32 cursor-pointer appearance-none bg-zinc-900 text-right text-lg text-zinc-300 outline-none hover:text-zinc-100"
                    @change="handleMonthChange">
                    <option
                        v-for="(name, index) in MONTH_NAMES"
                        :key="name"
                        :value="index"
                        class="bg-zinc-900">
                        {{ name }}
                    </option>
                </select>
                <select
                    name="year-selector"
                    :value="selectedYear"
                    class="w-24 cursor-pointer appearance-none bg-zinc-900 text-lg text-zinc-300 outline-none hover:text-zinc-100"
                    @change="handleYearChange">
                    <option
                        v-for="year in yearOptions"
                        :key="year"
                        :value="year"
                        class="bg-zinc-900">
                        {{ year }}
                    </option>
                </select>
            </div>
            <AppButton
                label="Add Booking"
                @click="handleAddBooking">
                <template #icon>
                    <Plus />
                </template>
            </AppButton>
        </div>

        <div
            class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-white/10 bg-zinc-900 shadow-md">
            <div
                class="grid shrink-0 grid-cols-7 border-b border-white/10 bg-zinc-950/50 text-center text-xs font-semibold text-zinc-400 uppercase">
                <div
                    v-for="weekday in DAYS_OF_WEEK"
                    :key="weekday"
                    class="px-4 py-2.5">
                    {{ weekday }}
                </div>
            </div>

            <div
                class="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 divide-x divide-y divide-zinc-800 overflow-hidden bg-zinc-900">
                <div
                    v-for="(day, dayIndex) in calendarDays"
                    :key="day.dateStr"
                    :class="[
                        'flex min-h-0 cursor-pointer flex-col justify-between p-2 transition hover:bg-zinc-800/40',
                        !day.isCurrentMonth ? 'bg-zinc-950/40 opacity-40' : '',
                        day.isToday ? 'bg-lime-500/5 ring-1 ring-lime-500/30 ring-inset' : '',
                    ]"
                    @click="handleCellClick(day)">
                    <div class="mb-1 flex items-center justify-between">
                        <span
                            class="flex h-6 w-6 items-center justify-center rounded-md font-mono text-xs font-bold">
                            {{ day.dayNumber }}
                        </span>
                    </div>

                    <div class="flex flex-1 flex-col justify-start gap-1.5">
                        <div
                            v-for="b in getStaysForDate(day.dateStr)"
                            :key="'stay-' + getBookingKey(b)"
                            class="group relative z-10 hover:z-50">
                            <div
                                class="flex h-13 cursor-pointer flex-col justify-center px-2 py-1.5 shadow-sm transition"
                                :class="[
                                    multiDayStyling(b, day.dateStr, dayIndex),
                                    getStatusStyle(
                                        b.status,
                                        true,
                                        hoveredBookingId === getBookingKey(b)
                                    ),
                                ]"
                                @mouseenter="hoveredBookingId = getBookingKey(b)"
                                @mouseleave="hoveredBookingId = null"
                                @click="handleBookingClick(b, $event)">
                                <template v-if="isFirstVisibleBlock(b, day.dateStr, dayIndex)">
                                    <div class="flex min-w-0 items-center justify-between gap-1.5">
                                        <div>
                                            <div class="truncate text-xs font-semibold">
                                                {{ b.guestName }}
                                            </div>
                                            <div class="mt-1 truncate text-[10px] text-zinc-400">
                                                {{ b.listing }}
                                            </div>
                                        </div>
                                        <div
                                            v-if="
                                                b.status !== 'Unavailable' &&
                                                selectedProperty === 'all'
                                            "
                                            class="shrink-0"
                                            :class="getPropertyStyle(b.propertyId)">
                                            {{ b.propertyId }}
                                        </div>
                                    </div>
                                </template>
                                <div
                                    v-else-if="isWeekContinuationBlock(b, day.dateStr, dayIndex)"
                                    class="truncate text-xs font-medium text-zinc-400">
                                    <span class="mr-1 opacity-60">↳</span>{{ b.guestName }}
                                </div>
                            </div>

                            <div
                                class="pointer-events-none absolute z-50 w-52 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100"
                                :class="getPopoverPositionClass(dayIndex)">
                                <div
                                    class="rounded-md border border-white/10 bg-zinc-950/70 p-2.5 text-xs shadow-md backdrop-blur-xs">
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
                                        v-if="b.status === 'Waiting for payment'"
                                        class="mt-1.5 rounded bg-amber-500/10 p-1 text-xs text-amber-300">
                                        Payment pending
                                    </div>
                                    <div
                                        v-if="b.notes"
                                        class="mt-1.5 border-t border-white/10 pt-1.5 text-xs text-zinc-300">
                                        {{ b.notes }}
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
