<script setup lang="ts">
import { ref, computed } from 'vue';
import { storeToRefs } from 'pinia';
import { Coins, Hash, IdCard, Trash } from '@lucide/vue';
import { useBookingSync } from '@/composables/useBookingSync';
import { BOOKING_STATUS } from '@/config/status';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Booking, BookingChannel, BookingPayload, BookingFormState } from '@/types/booking';
import type { PropertyId } from '@/types/property';
import { calculateNights, getCurrentDate } from '@/utils/date';
import { calculateOwnerPayout, hasOwnerPayoutForBooking } from '@/utils/finance';
import { formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import BaseModal from '@/components/ui/BaseModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface ListingOption {
    label: string;
    value: string;
}

interface Props {
    bookingToEdit?: Booking | null;
    currentProperty?: PropertyId | 'all';
    checkInDate?: string;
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
const LISTING_OPTIONS: ListingOption[] = BOOKING_CHANNELS.map((channel) => ({
    label: channel,
    value: channel,
}));
const STATUS_OPTIONS: ListingOption[] = BOOKING_STATUS.map((status) => ({
    label: status,
    value: status,
}));

const { bookingToEdit = null, currentProperty = 'all', checkInDate = '' } = defineProps<Props>();
const emit = defineEmits<{
    close: [];
    save: [payload: BookingPayload];
}>();

const propertyStore = usePropertyStore();
const { sortedProperties } = storeToRefs(propertyStore);
const bookingStore = useBookingStore();
const financeStore = useFinanceStore();
const { deleteBooking } = useBookingSync();

const isOpen = ref<boolean>(true);
const isDeleting = ref<boolean>(false);
const form = ref<BookingFormState>({
    propertyId: resolveInitialProperty(),
    bookingId: bookingToEdit?.bookingId || '',
    guestName: bookingToEdit?.guestName || '',
    checkIn: bookingToEdit?.checkIn || checkInDate || getCurrentDate(),
    checkOut: bookingToEdit?.checkOut || '',
    nights: bookingToEdit?.nights || 1,
    payout: bookingToEdit?.payout || '',
    listing: bookingToEdit?.listing || '',
    status: bookingToEdit?.status || 'Booked',
    notes: bookingToEdit?.notes || '',
});

const isUnavailable = computed<boolean>(() => form.value.listing === 'Unavailable');
const ownerPayoutDisplay = computed<number>(() =>
    isUnavailable.value ? 0 : calculateOwnerPayout(Number(form.value.payout) || 0)
);
const hasExistingPayout = computed<boolean>(() =>
    bookingToEdit
        ? hasOwnerPayoutForBooking(financeStore.sheetPropertyFinances, bookingToEdit.bookingId)
        : false
);
const stayDates = computed<[string, string]>({
    get: (): [string, string] => [form.value.checkIn, form.value.checkOut],
    set: ([start, end]: [string, string]) => {
        form.value.checkIn = start || '';
        form.value.checkOut = end || '';
        if (start && end) {
            form.value.nights = calculateNights(start, end);
        }
    },
});
const validationError = computed<string | null>(() => {
    if (!form.value.checkIn || !form.value.checkOut) return null;
    if (!form.value.propertyId) return 'Please select a property.';
    if (!form.value.listing) return 'Please select a channel.';
    if (form.value.checkIn >= form.value.checkOut) {
        return 'Check-out date must be after check-in date.';
    }

    const conflictingBooking = bookingStore.hasDateConflict(
        form.value.propertyId,
        form.value.checkIn,
        form.value.checkOut,
        bookingToEdit?.bookingId
    );

    if (conflictingBooking) {
        return `Date conflict! Overlaps with booking ${conflictingBooking.bookingId} (${conflictingBooking.guestName}: ${conflictingBooking.checkIn} to ${conflictingBooking.checkOut}).`;
    }

    return null;
});
const checkInMinDate = computed<string>(() => (bookingToEdit ? '' : getCurrentDate()));
const propertyOptions = computed<ListingOption[]>(() => {
    const options: ListingOption[] = sortedProperties.value.map((property) => ({
        label: property.name.replace(/^Mai House (?:Jogja|Bali) - /, ''),
        value: property.id,
    }));

    const currentId = form.value.propertyId;
    if (currentId && !options.some((opt) => opt.value === currentId)) {
        options.unshift({ label: currentId, value: currentId });
    }

    return options;
});

function resolveInitialProperty(): PropertyId | '' {
    if (bookingToEdit?.propertyId) return bookingToEdit.propertyId;
    if (currentProperty && currentProperty !== 'all') return currentProperty;
    return '';
}
function handleClosed(): void {
    emit('close');
}
async function handleDeleteBooking(): Promise<void> {
    if (!bookingToEdit || isDeleting.value) return;

    isDeleting.value = true;
    try {
        const deleted = await deleteBooking(bookingToEdit);
        if (deleted) {
            isOpen.value = false;
        }
    } finally {
        isDeleting.value = false;
    }
}
function handleSubmit(): void {
    if (validationError.value || isDeleting.value) return;

    const propertyId = form.value.propertyId;
    if (!propertyId || !form.value.listing) return;

    const payout = isUnavailable.value ? 0 : Number(form.value.payout) || 0;

    emit('save', {
        propertyId,
        bookingId: form.value.bookingId.trim(),
        guestName: form.value.guestName.trim(),
        checkIn: form.value.checkIn,
        checkOut: form.value.checkOut,
        nights: Number(form.value.nights),
        payout,
        ownerPayout: ownerPayoutDisplay.value,
        listing: form.value.listing,
        status: form.value.status,
        notes: form.value.notes?.trim(),
    });
}
</script>

<template>
    <BaseModal
        v-model="isOpen"
        size="2xl"
        :title="bookingToEdit ? 'Edit Booking' : 'New Booking'"
        :busy="isDeleting"
        @closed="handleClosed">
        <form
            id="booking-form"
            class="space-y-4 pt-1"
            @submit.prevent="handleSubmit">
            <div
                v-if="validationError"
                class="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
                {{ validationError }}
            </div>

            <SelectDropdown
                v-model="form.propertyId"
                input-label="Property"
                placeholder="Select property"
                :options="propertyOptions" />

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextInput
                    id="bookingId"
                    v-model.trim="form.bookingId"
                    input-label="Booking ID"
                    type="text"
                    placeholder="MHJ-000000"
                    required
                    :disabled="Boolean(bookingToEdit)">
                    <template #icon>
                        <Hash />
                    </template>
                </TextInput>
                <TextInput
                    id="guestName"
                    v-model="form.guestName"
                    input-label="Guest Name"
                    type="text"
                    placeholder="Full Name"
                    required>
                    <template #icon>
                        <IdCard />
                    </template>
                </TextInput>
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div class="sm:col-span-2">
                    <DatePicker
                        v-model="stayDates"
                        mode="range"
                        :width="420"
                        input-label="Stay Dates (Check In → Check Out)"
                        placeholder="Select check-in & check-out dates"
                        :min-date="checkInMinDate" />
                </div>
                <div class="relative">
                    <span
                        class="pointer-events-none absolute top-0 left-2.5 origin-left -translate-y-1/2 bg-mist-900 px-1.5 text-xs font-medium text-mist-400">
                        Nights
                    </span>
                    <div
                        class="flex h-10 w-full items-center rounded-md border border-mist-800 bg-mist-900 px-2.5 font-mono text-sm text-mist-200 shadow-md">
                        {{ form.nights }}
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <SelectDropdown
                    v-model="form.listing"
                    input-label="Channel"
                    placeholder="Select channel"
                    :options="LISTING_OPTIONS" />
                <SelectDropdown
                    v-model="form.status"
                    input-label="Status"
                    placeholder="Select status"
                    :options="STATUS_OPTIONS" />
                <TextInput
                    id="payout"
                    v-model.number="form.payout"
                    input-label="Payout"
                    type="number"
                    :min="isUnavailable ? 0 : 1"
                    placeholder="1000000"
                    :required="!isUnavailable">
                    <template #icon>
                        <Coins />
                    </template>
                </TextInput>
            </div>

            <div
                v-if="!isUnavailable"
                class="flex items-center justify-between rounded-md border border-mist-800 bg-mist-950/60 px-3 py-2 font-mono text-xs">
                <span class="flex items-center gap-1.5 text-mist-400">
                    Owner Payout (15% each)
                    <span
                        v-if="hasExistingPayout"
                        class="rounded-xs bg-emerald-400/10 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                        PAID
                    </span>
                </span>
                <span class="font-semibold text-mist-200">
                    {{ formatIDR(ownerPayoutDisplay) }}
                </span>
            </div>

            <TextInput
                id="notes"
                v-model.trim="form.notes"
                input-label="Notes"
                type="text"
                placeholder="Special requests, extra beds..." />
        </form>

        <template #footer="{ close }">
            <div
                class="flex items-center gap-3"
                :class="bookingToEdit ? 'justify-between' : 'justify-end'">
                <AppButton
                    v-if="bookingToEdit"
                    class="-ml-2"
                    label="Delete booking"
                    variant="text"
                    color="rose"
                    :disabled="isDeleting"
                    @click="handleDeleteBooking">
                    <template #icon>
                        <Trash />
                    </template>
                </AppButton>

                <div class="flex items-center gap-2">
                    <AppButton
                        label="Cancel"
                        variant="text"
                        :disabled="isDeleting"
                        @click="close" />
                    <AppButton
                        form="booking-form"
                        type="submit"
                        :disabled="Boolean(validationError) || isDeleting"
                        :label="bookingToEdit ? 'Update Booking' : 'Save Booking'" />
                </div>
            </div>
        </template>
    </BaseModal>
</template>
