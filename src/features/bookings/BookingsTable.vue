<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { RouterLink } from 'vue-router';
import {
    ChevronDown,
    ChevronRight,
    ChevronUp,
    KeyRound,
    Trash,
    X,
    BanknoteCheck,
} from '@lucide/vue';
import { useBookingSync } from '@/composables/useBookingSync';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { getPropertyStyle } from '@/config/properties';
import { BOOKING_STATUS } from '@/config/status';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import type {
    Booking,
    BookingChannel,
    BookingGroup,
    BookingPayload,
    BookingStatus,
} from '@/types/booking';
import { calculateNights, formatDate } from '@/utils/date';
import {
    calculateOwnerPayout,
    calculatePropertyPayoutAmounts,
    getPropertyPayoutSplit,
    hasOwnerPayoutForBooking,
    type PropertyPayoutAmounts,
    type PropertyPayoutSplit,
} from '@/utils/finance';
import { formatIDR } from '@/utils/money';
import { pluralize } from '@/utils/pluralize';

import AppButton from '@/components/ui/AppButton.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import StatusBadge from '@/components/ui/StatusBadge.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    groups: BookingGroup[];
    showPropertyColumn?: boolean;
    currentMonthKey?: string;
    currentDateKey?: string;
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

interface DetailEditForm {
    guestName: string;
    listing: BookingChannel;
    status: BookingStatus;
    checkIn: string;
    checkOut: string;
    nights: number;
    payout: number | '';
    doorCode: string;
    notes: string;
}

interface DetailFieldErrors {
    guestName: string;
    stayDates: string;
}

const BOOKING_CHANNELS: readonly BookingChannel[] = [
    'Agoda.com',
    'Airbnb',
    'Booking.com',
    'Tiket.com',
    'Trip.com',
    'Unavailable',
    'Whatsapp',
];
const LISTING_OPTIONS: SelectOption<BookingChannel>[] = BOOKING_CHANNELS.map((channel) => ({
    label: channel,
    value: channel,
}));
const STATUS_OPTIONS: SelectOption<BookingStatus>[] = BOOKING_STATUS.map((status) => ({
    label: status,
    value: status,
}));

const {
    groups,
    showPropertyColumn = false,
    currentMonthKey = '',
    currentDateKey = '',
} = defineProps<Props>();
const emit = defineEmits<{
    edit: [booking: Booking];
    delete: [booking: Booking];
}>();
const collapsedMonths = defineModel<string[]>('collapsedMonths', { default: () => [] });

const bookingStore = useBookingStore();
const { saveBookingWithPayoutCheck } = useBookingSync();
const financeStore = useFinanceStore();
useEscapeKey(clearSelection, {
    enabled: () => selectedBooking.value !== null,
    disabled: () => isSaving.value,
});

const selectedBookingKey = ref<string | null>(null);
const isSaving = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);
const editForm = ref<DetailEditForm>(createEmptyForm());

const collapsedSet = computed<Set<string>>(() => new Set(collapsedMonths.value));
const flatBookings = computed<Booking[]>(() => {
    const result: Booking[] = [];
    for (let i = 0; i < groups.length; i++) {
        const group = groups[i];
        if (!group) continue;
        for (let j = 0; j < group.bookings.length; j++) {
            const b = group.bookings[j];
            if (b) result.push(b);
        }
    }
    return result;
});
const selectedIndex = computed<number>(() => {
    if (!selectedBookingKey.value) return -1;
    return flatBookings.value.findIndex((b) => getBookingKey(b) === selectedBookingKey.value);
});
const selectedBooking = computed<Booking | null>(() => {
    const idx = selectedIndex.value;
    return idx >= 0 ? (flatBookings.value[idx] ?? null) : null;
});
const hasPrev = computed<boolean>(() => selectedIndex.value > 0);
const hasNext = computed<boolean>(
    () => selectedIndex.value >= 0 && selectedIndex.value < flatBookings.value.length - 1
);
const isSelectedUnavailable = computed<boolean>(() =>
    Boolean(selectedBooking.value?.bookingId.includes('UNAVAILABLE'))
);
const stayDates = computed<[string, string]>({
    get: (): [string, string] => [editForm.value.checkIn, editForm.value.checkOut],
    set: ([start, end]: [string, string]) => {
        editForm.value.checkIn = start || '';
        editForm.value.checkOut = end || '';
        if (start && end) {
            editForm.value.nights = calculateNights(start, end);
        }
    },
});
const activePayoutSplit = computed<PropertyPayoutSplit>(() =>
    getPropertyPayoutSplit(selectedBooking.value?.propertyId)
);
const payoutAmounts = computed<PropertyPayoutAmounts>(() =>
    calculatePropertyPayoutAmounts(
        Number(editForm.value.payout) || 0,
        selectedBooking.value?.propertyId
    )
);
const isAsymmetricSplit = computed<boolean>(
    () => activePayoutSplit.value.danhPct !== activePayoutSplit.value.citraPct
);
const isDirty = computed<boolean>(() => {
    const b = selectedBooking.value;
    if (!b) return false;

    return (
        editForm.value.guestName !== b.guestName ||
        editForm.value.listing !== b.listing ||
        editForm.value.status !== b.status ||
        editForm.value.checkIn !== b.checkIn ||
        editForm.value.checkOut !== b.checkOut ||
        (Number(editForm.value.payout) || 0) !== (Number(b.payout) || 0) ||
        editForm.value.doorCode.trim() !== (b.doorCode || '') ||
        editForm.value.notes.trim() !== (b.notes || '')
    );
});
const conflictError = computed<string | null>(() => {
    const b = selectedBooking.value;
    if (
        !b ||
        !editForm.value.checkIn ||
        !editForm.value.checkOut ||
        editForm.value.checkIn >= editForm.value.checkOut
    ) {
        return null;
    }

    const conflict = bookingStore.hasDateConflict(
        b.propertyId,
        editForm.value.checkIn,
        editForm.value.checkOut,
        b.bookingId
    );
    if (conflict) {
        return `Date conflict with ${conflict.guestName} (${conflict.checkIn} to ${conflict.checkOut}).`;
    }

    return null;
});
const fieldErrors = computed<DetailFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    let stayDatesError = '';

    if (
        editForm.value.checkIn &&
        editForm.value.checkOut &&
        editForm.value.checkIn >= editForm.value.checkOut
    ) {
        stayDatesError = 'Check-out must be after check-in';
    } else if (show && !editForm.value.checkIn && !editForm.value.checkOut) {
        stayDatesError = 'Select check-in & check-out dates';
    } else if (show && !editForm.value.checkIn) {
        stayDatesError = 'Select check-in date';
    } else if (show && !editForm.value.checkOut) {
        stayDatesError = 'Select check-out date';
    }

    return {
        guestName: show && !editForm.value.guestName.trim() ? 'Guest name is required' : '',
        stayDates: stayDatesError,
    };
});
const hasValidationErrors = computed<boolean>(
    () => Boolean(conflictError.value) || Object.values(fieldErrors.value).some(Boolean)
);

watch(
    selectedBooking,
    (booking, prevBooking) => {
        if (!booking) {
            hasAttemptedSubmit.value = false;
            submitAttemptCount.value = 0;
            editForm.value = createEmptyForm();
            return;
        }
        const switchedBooking =
            !prevBooking || getBookingKey(booking) !== getBookingKey(prevBooking);
        if (switchedBooking || (!isSaving.value && !isDirty.value)) {
            hasAttemptedSubmit.value = false;
            submitAttemptCount.value = 0;
            editForm.value = createFormFromBooking(booking);
        }
    },
    { immediate: true }
);

function createEmptyForm(): DetailEditForm {
    return {
        guestName: '',
        listing: 'Airbnb',
        status: 'Booked',
        checkIn: '',
        checkOut: '',
        nights: 1,
        payout: '',
        doorCode: '',
        notes: '',
    };
}
function createFormFromBooking(b: Booking): DetailEditForm {
    return {
        guestName: b.guestName,
        listing: b.listing,
        status: b.status,
        checkIn: b.checkIn,
        checkOut: b.checkOut,
        nights: b.nights,
        payout: b.payout || '',
        doorCode: b.doorCode || '',
        notes: b.notes || '',
    };
}
function getBookingKey(b: Booking): string {
    return b.id || b.bookingId;
}
function toggleMonth(key: string): void {
    if (collapsedSet.value.has(key)) {
        collapsedMonths.value = collapsedMonths.value.filter((m) => m !== key);
    } else {
        collapsedMonths.value = [...collapsedMonths.value, key];
    }
}
function isCurrentBooking(b: Booking): boolean {
    if (!currentDateKey) return false;
    return (
        currentDateKey >= b.checkIn &&
        currentDateKey <= b.checkOut &&
        b.status !== 'Waiting for payout'
    );
}
function isSelectedBooking(b: Booking): boolean {
    return selectedBookingKey.value === getBookingKey(b);
}
function selectBooking(b: Booking): void {
    selectedBookingKey.value = getBookingKey(b);
}
function clearSelection(): void {
    selectedBookingKey.value = null;
}
function stepSelection(offset: -1 | 1): void {
    const nextIdx = selectedIndex.value + offset;
    const target = flatBookings.value[nextIdx];
    if (target) {
        selectedBookingKey.value = getBookingKey(target);
    }
}
function resetForm(): void {
    if (selectedBooking.value) {
        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;
        editForm.value = createFormFromBooking(selectedBooking.value);
    }
}
async function handleSave(): Promise<void> {
    const target = selectedBooking.value;
    if (!target || isSaving.value || !isDirty.value) return;

    hasAttemptedSubmit.value = true;
    if (hasValidationErrors.value) {
        submitAttemptCount.value += 1;
        return;
    }

    isSaving.value = true;
    try {
        const numericPayout = Number(editForm.value.payout) || 0;
        const payload: BookingPayload = {
            propertyId: target.propertyId,
            bookingId: target.bookingId,
            listing: editForm.value.listing,
            guestName: editForm.value.guestName.trim(),
            checkIn: editForm.value.checkIn,
            checkOut: editForm.value.checkOut,
            nights: calculateNights(editForm.value.checkIn, editForm.value.checkOut),
            payout: numericPayout,
            ownerPayout: calculateOwnerPayout(numericPayout, target.propertyId),
            status: editForm.value.status,
            notes: editForm.value.notes.trim() || undefined,
            calendarEventId: target.calendarEventId,
            doorCode: editForm.value.doorCode.trim() || undefined,
        };

        const outcome = await saveBookingWithPayoutCheck(payload, target);
        if (outcome === 'saved') {
            hasAttemptedSubmit.value = false;
            editForm.value = createFormFromBooking({
                ...target,
                ...payload,
            });
        } else if (outcome === 'transfer_opened') {
            hasAttemptedSubmit.value = false;
            const latest = bookingStore.bookings.find(
                (b) => b.id === target.id || b.bookingId === target.bookingId
            );
            editForm.value = createFormFromBooking(latest ?? target);
        }
    } finally {
        isSaving.value = false;
    }
}
</script>

<template>
    <div
        class="flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border border-white/10 bg-zinc-900 shadow-md lg:flex-row">
        <div
            class="min-h-0 min-w-0 flex-1 overflow-auto scroll-mask-b"
            :class="{ 'hidden lg:block': selectedBooking }">
            <table class="w-full text-left text-sm text-zinc-300">
                <thead
                    class="sticky top-0 z-10 border-b border-white/10 bg-zinc-950/75 text-xs font-semibold text-zinc-400 uppercase backdrop-blur-md">
                    <tr class="h-12">
                        <th class="w-36 px-4 py-2.5">Listing</th>
                        <th class="px-4 py-2.5">Guest</th>
                        <th class="w-60 px-4 py-2.5 text-center">Stay Date</th>
                        <th class="w-10 px-4 py-2.5 text-center">Nights</th>
                        <th class="w-40 px-4 py-2.5 text-right">Payout</th>
                    </tr>
                </thead>
                <template
                    v-for="group in groups"
                    :key="group.key">
                    <tbody
                        :data-month-key="group.key"
                        class="scroll-mt-10 border-t border-b border-zinc-800 bg-zinc-950/40">
                        <tr>
                            <td colspan="5">
                                <button
                                    type="button"
                                    class="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 font-semibold text-zinc-200 hover:bg-zinc-800/40 focus:outline-none focus-visible:ring-1 focus-visible:ring-lime-500"
                                    @click="toggleMonth(group.key)">
                                    <span class="flex items-center gap-2">
                                        <component
                                            :is="
                                                collapsedSet.has(group.key)
                                                    ? ChevronRight
                                                    : ChevronDown
                                            "
                                            class="text-zinc-400" />
                                        {{ group.label }}
                                        <span
                                            v-if="group.key === currentMonthKey"
                                            class="rounded-md bg-lime-500/10 px-1.5 py-0.5 text-[10px] font-medium text-lime-400">
                                            Current
                                        </span>
                                    </span>
                                    <span
                                        class="rounded-md bg-zinc-800 px-2.5 py-0.5 text-xs font-normal text-zinc-400">
                                        {{ group.count }}
                                    </span>
                                </button>
                            </td>
                        </tr>
                    </tbody>

                    <tbody
                        v-show="!collapsedSet.has(group.key)"
                        class="divide-y divide-zinc-800">
                        <tr
                            v-for="b in group.bookings"
                            :key="getBookingKey(b)"
                            class="h-16 cursor-pointer border-l-2 transition"
                            :class="[
                                isSelectedBooking(b)
                                    ? 'border-l-lime-400 bg-zinc-800/70'
                                    : isCurrentBooking(b) && b.status === 'Booked'
                                      ? 'border-l-lime-500/60 bg-lime-500/5 text-lime-400 hover:bg-lime-500/15'
                                      : 'border-l-transparent hover:bg-zinc-800/40',
                            ]"
                            @click="selectBooking(b)">
                            <td class="px-4 py-0">
                                <div class="flex flex-col justify-center gap-1">
                                    <span class="ml-1 leading-none text-zinc-200">
                                        {{ b.listing }}
                                    </span>
                                    <div
                                        v-if="
                                            showPropertyColumn &&
                                            !b.bookingId.includes('UNAVAILABLE')
                                        "
                                        class="mt-1">
                                        <RouterLink
                                            :to="{
                                                name: 'property-detail',
                                                params: { id: b.propertyId },
                                            }"
                                            :class="getPropertyStyle(b.propertyId)"
                                            @click.stop>
                                            {{ b.propertyId }}
                                        </RouterLink>
                                    </div>
                                </div>
                            </td>
                            <td class="px-4 py-0">
                                <div class="flex flex-col justify-center gap-2">
                                    <span class="leading-none font-medium">
                                        {{ b.guestName }}
                                    </span>
                                    <span
                                        v-if="!b.bookingId.includes('UNAVAILABLE')"
                                        class="font-mono text-xs leading-none text-zinc-400">
                                        {{ b.bookingId }}
                                    </span>
                                    <span
                                        v-if="b.bookingId.includes('UNAVAILABLE') && b.notes"
                                        class="font-mono text-xs leading-none text-zinc-400">
                                        {{ b.notes }}
                                    </span>
                                </div>
                            </td>
                            <td class="px-4 py-0">
                                <div
                                    class="flex items-center justify-center font-mono text-[13px] leading-none font-medium whitespace-nowrap text-zinc-300">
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
                                </div>
                            </td>
                            <td class="px-4 py-0 text-center">
                                <span class="font-mono leading-none text-zinc-300">
                                    {{ b.nights }}
                                </span>
                            </td>
                            <td class="px-4 py-0 text-right">
                                <div class="group relative">
                                    <div class="flex flex-col items-end justify-center gap-1">
                                        <div
                                            v-if="!b.bookingId.includes('UNAVAILABLE')"
                                            class="font-mono text-sm leading-none font-bold whitespace-nowrap">
                                            {{ formatIDR(b.payout) }}
                                        </div>
                                        <StatusBadge
                                            class="mt-1"
                                            :status="b.status" />
                                    </div>
                                    <div
                                        v-if="b.payout !== 0"
                                        class="pointer-events-none absolute top-1 bottom-full -left-50 z-30 mb-1.5 w-48 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100">
                                        <div
                                            class="rounded-md border border-white/10 bg-zinc-900 p-2.5 text-xs shadow-md">
                                            <div class="space-y-1 font-mono">
                                                <div class="flex items-center justify-between">
                                                    <span class="font-medium text-zinc-400">
                                                        Danh ({{
                                                            getPropertyPayoutSplit(b.propertyId)
                                                                .danhPct
                                                        }}%)
                                                    </span>
                                                    <span class="font-semibold text-zinc-200">
                                                        {{
                                                            formatIDR(
                                                                calculatePropertyPayoutAmounts(
                                                                    b.payout,
                                                                    b.propertyId
                                                                ).danh
                                                            )
                                                        }}
                                                    </span>
                                                </div>
                                                <div class="flex items-center justify-between">
                                                    <span class="font-medium text-zinc-400">
                                                        Citra ({{
                                                            getPropertyPayoutSplit(b.propertyId)
                                                                .citraPct
                                                        }}%)
                                                    </span>
                                                    <span class="font-semibold text-zinc-200">
                                                        {{
                                                            formatIDR(
                                                                calculatePropertyPayoutAmounts(
                                                                    b.payout,
                                                                    b.propertyId
                                                                ).citra
                                                            )
                                                        }}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </td>
                        </tr>
                    </tbody>
                </template>
            </table>
        </div>

        <Transition
            enter-active-class="transition-all duration-200 ease-out"
            enter-from-class="translate-x-full opacity-0"
            enter-to-class="translate-x-0 opacity-100"
            leave-active-class="transition-all duration-150 ease-in"
            leave-from-class="translate-x-0 opacity-100"
            leave-to-class="translate-x-full opacity-0">
            <aside
                v-if="selectedBooking"
                class="flex min-h-0 w-full shrink-0 flex-col bg-zinc-950/35 lg:w-96 lg:border-l lg:border-white/10 xl:w-105">
                <div class="flex shrink-0 items-center justify-between truncate px-4 py-2.5">
                    <div class="flex h-8 items-center gap-2 truncate">
                        <RouterLink
                            v-if="!isSelectedUnavailable"
                            :to="{
                                name: 'property-detail',
                                params: { id: selectedBooking.propertyId },
                            }"
                            :class="getPropertyStyle(selectedBooking.propertyId)">
                            {{ selectedBooking.propertyId }}
                        </RouterLink>

                        <span class="truncate pr-2 font-mono text-xs text-zinc-400">
                            {{ selectedBooking.bookingId }}
                        </span>
                    </div>

                    <div class="flex items-center gap-1">
                        <span class="mr-2 font-mono text-[11px] whitespace-nowrap text-zinc-500">
                            {{ selectedIndex + 1 }} of {{ flatBookings.length }}
                        </span>
                        <button
                            type="button"
                            :disabled="!hasPrev"
                            class="cursor-pointer rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-default disabled:opacity-30"
                            title="Previous booking"
                            @click="stepSelection(-1)">
                            <ChevronUp />
                        </button>
                        <button
                            type="button"
                            :disabled="!hasNext"
                            class="cursor-pointer rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 disabled:cursor-default disabled:opacity-30"
                            title="Next booking"
                            @click="stepSelection(1)">
                            <ChevronDown />
                        </button>
                        <button
                            type="button"
                            class="ml-1 cursor-pointer rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
                            title="Close details"
                            @click="clearSelection">
                            <X />
                        </button>
                    </div>
                </div>

                <form
                    class="flex min-h-0 flex-1 flex-col"
                    novalidate
                    @submit.prevent="handleSave">
                    <div class="min-h-0 flex-1 space-y-6 p-4 text-xs">
                        <div
                            v-if="conflictError"
                            class="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                            {{ conflictError }}
                        </div>

                        <TextInput
                            id="detailGuestName"
                            v-model="editForm.guestName"
                            input-label="Guest Name"
                            type="text"
                            required
                            :error="fieldErrors.guestName"
                            :shake-key="submitAttemptCount" />

                        <div class="grid grid-cols-2 gap-3">
                            <SelectDropdown
                                v-model="editForm.status"
                                input-label="Status"
                                required
                                :options="STATUS_OPTIONS" />

                            <SelectDropdown
                                v-model="editForm.listing"
                                input-label="Channel"
                                required
                                :options="LISTING_OPTIONS" />
                        </div>

                        <DatePicker
                            v-model="stayDates"
                            mode="range"
                            required
                            :error="Boolean(conflictError) || fieldErrors.stayDates"
                            :shake-key="submitAttemptCount"
                            :input-label="`Stay Dates • ${pluralize(editForm.nights, 'night')}`"
                            placeholder="Select check-in & check-out dates" />

                        <div
                            v-if="!isSelectedUnavailable"
                            class="grid grid-cols-2 gap-3">
                            <div class="min-w-0">
                                <div class="relative">
                                    <span
                                        class="pointer-events-none absolute top-0 left-2.5 origin-left -translate-y-1/2 bg-zinc-900 px-1.5 text-xs font-medium text-zinc-400">
                                        Door Code
                                    </span>
                                    <div
                                        class="flex h-9 w-full items-center rounded-md border border-white/10 bg-zinc-950/50 px-2.5 font-mono text-[12.5px] text-zinc-200 shadow-md">
                                        <span
                                            class="pointer-events-none absolute inset-y-0 left-3.5 flex items-center">
                                            <KeyRound class="text-zinc-500" />
                                        </span>
                                        <span class="pl-6">{{ editForm.doorCode }}</span>
                                    </div>
                                </div>
                            </div>

                            <div class="relative">
                                <TextInput
                                    id="detailPayout"
                                    v-model.number="editForm.payout"
                                    input-label="Payout"
                                    type="number"
                                    min="0">
                                    <template #icon>
                                        <BanknoteCheck :size="17" />
                                    </template>
                                    <template #suffix>
                                        <span
                                            v-if="
                                                hasOwnerPayoutForBooking(
                                                    financeStore.sheetPropertyFinances,
                                                    selectedBooking.bookingId
                                                )
                                            "
                                            class="rounded-xs bg-emerald-400/10 px-1 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                                            PAID
                                        </span>
                                    </template>
                                </TextInput>
                                <div
                                    v-if="payoutAmounts.totalOwnerDraw > 0"
                                    class="mx-1.5 mt-1 -mb-3 space-y-0.5 font-mono text-[10px]">
                                    <template v-if="isAsymmetricSplit">
                                        <div class="flex items-center justify-between">
                                            <p class="text-zinc-400">
                                                Danh ({{ activePayoutSplit.danhPct }}%):
                                            </p>
                                            <p class="font-semibold text-lime-400">
                                                {{ formatIDR(payoutAmounts.danh) }}
                                            </p>
                                        </div>
                                        <div class="flex items-center justify-between">
                                            <p class="text-zinc-400">
                                                Citra ({{ activePayoutSplit.citraPct }}%):
                                            </p>
                                            <p class="font-semibold text-sky-400">
                                                {{ formatIDR(payoutAmounts.citra) }}
                                            </p>
                                        </div>
                                    </template>
                                    <div
                                        v-else
                                        class="flex items-center justify-between">
                                        <p class="text-zinc-400">
                                            Each ({{ activePayoutSplit.citraPct }}%):
                                        </p>
                                        <p class="font-semibold text-lime-400">
                                            {{ formatIDR(payoutAmounts.citra) }}
                                        </p>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <div class="group relative">
                            <textarea
                                id="detailNotes"
                                v-model="editForm.notes"
                                rows="4"
                                placeholder=" "
                                class="peer w-full resize-y rounded-md border border-white/10 bg-zinc-950/50 px-3 py-2 text-xs leading-relaxed text-zinc-200 shadow-md transition-all outline-none hover:border-white/20 focus:border-lime-300 focus:ring-2 focus:ring-zinc-900 focus:ring-offset-2 focus:ring-offset-zinc-900" />
                            <label
                                for="detailNotes"
                                class="pointer-events-none absolute top-0 left-2.5 origin-left -translate-y-1/2 bg-zinc-900 px-1.5 text-xs font-medium text-zinc-400 transition-all duration-150 peer-placeholder-shown:top-2 peer-placeholder-shown:left-2 peer-placeholder-shown:translate-y-0 peer-placeholder-shown:bg-transparent peer-placeholder-shown:text-sm peer-placeholder-shown:font-normal peer-placeholder-shown:text-zinc-500 peer-focus:top-0 peer-focus:left-2.5 peer-focus:-translate-y-1/2 peer-focus:bg-zinc-900 peer-focus:text-xs peer-focus:font-medium peer-focus:text-lime-300">
                                Notes
                            </label>
                        </div>
                    </div>

                    <div class="flex shrink-0 items-center justify-between px-4 py-3">
                        <AppButton
                            label="Delete"
                            variant="text"
                            color="rose"
                            @click="emit('delete', selectedBooking)">
                            <template #icon>
                                <Trash />
                            </template>
                        </AppButton>

                        <div class="flex items-center gap-2">
                            <AppButton
                                v-if="isDirty"
                                label="Reset"
                                variant="text"
                                :disabled="isSaving"
                                @click="resetForm" />
                            <AppButton
                                type="submit"
                                :disabled="!isDirty || isSaving"
                                :label="isSaving ? 'Saving...' : 'Save Changes'">
                                <template
                                    v-if="isSaving"
                                    #icon>
                                    <span
                                        class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-zinc-900 border-t-transparent" />
                                </template>
                            </AppButton>
                        </div>
                    </div>
                </form>
            </aside>
        </Transition>
    </div>
</template>
