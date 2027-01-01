<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { NotebookTabs, IdCard, Trash, House, PackagePlus, Tag, BanknoteCheck } from '@lucide/vue';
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
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface ListingOption {
    label: string;
    value: string;
}

interface BookingFieldErrors {
    propertyId: string;
    bookingId: string;
    guestName: string;
    stayDates: string;
    listing: string;
    payout: string;
}

interface Props {
    bookingToEdit?: Booking | null;
    currentProperty?: PropertyId | 'all';
    checkInDate?: string;
    saving?: boolean;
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

const {
    bookingToEdit = null,
    currentProperty = 'all',
    checkInDate = '',
    saving = false,
} = defineProps<Props>();
const emit = defineEmits<{
    close: [];
    save: [payload: BookingPayload];
}>();
const isOpen = defineModel<boolean>({ default: false });

const propertyStore = usePropertyStore();
const { sortedProperties } = storeToRefs(propertyStore);
const bookingStore = useBookingStore();
const financeStore = useFinanceStore();
const { deleteBooking } = useBookingSync();

const activeBooking = ref<Booking | null>(null);
const isDeleting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);
const form = ref<BookingFormState>(createFormState(null));

const isUnavailable = computed<boolean>(() => form.value.listing === 'Unavailable');
const ownerPayoutDisplay = computed<number>(() =>
    isUnavailable.value ? 0 : calculateOwnerPayout(Number(form.value.payout) || 0)
);
const hasExistingPayout = computed<boolean>(() =>
    activeBooking.value
        ? hasOwnerPayoutForBooking(
              financeStore.sheetPropertyFinances,
              activeBooking.value.bookingId
          )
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
const conflictError = computed<string | null>(() => {
    if (
        !form.value.propertyId ||
        !form.value.checkIn ||
        !form.value.checkOut ||
        form.value.checkIn >= form.value.checkOut
    ) {
        return null;
    }

    const conflictingBooking = bookingStore.hasDateConflict(
        form.value.propertyId,
        form.value.checkIn,
        form.value.checkOut,
        activeBooking.value?.bookingId
    );

    if (conflictingBooking) {
        return `Date conflict! Overlaps with booking ${conflictingBooking.bookingId} (${conflictingBooking.guestName}: ${conflictingBooking.checkIn} to ${conflictingBooking.checkOut}).`;
    }

    return null;
});
const fieldErrors = computed<BookingFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    let stayDatesError = '';

    if (form.value.checkIn && form.value.checkOut && form.value.checkIn >= form.value.checkOut) {
        stayDatesError = 'Check-out must be after check-in';
    } else if (show && !form.value.checkIn && !form.value.checkOut) {
        stayDatesError = 'Select check-in & check-out dates';
    } else if (show && !form.value.checkIn) {
        stayDatesError = 'Select check-in date';
    } else if (show && !form.value.checkOut) {
        stayDatesError = 'Select check-out date';
    }

    return {
        propertyId: show && !form.value.propertyId ? 'Select a property' : '',
        bookingId: show && !form.value.bookingId.trim() ? 'Booking ID is required' : '',
        guestName: show && !form.value.guestName.trim() ? 'Guest name is required' : '',
        stayDates: stayDatesError,
        listing: show && !form.value.listing ? 'Select a channel' : '',
        payout:
            show && !isUnavailable.value && !(Number(form.value.payout) > 0)
                ? 'Enter a valid payout'
                : '',
    };
});
const hasValidationErrors = computed<boolean>(
    () => Boolean(conflictError.value) || Object.values(fieldErrors.value).some(Boolean)
);
const checkInMinDate = computed<string>(() => (activeBooking.value ? '' : getCurrentDate()));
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
const isBusy = computed<boolean>(() => isDeleting.value || saving);
const isDirty = computed<boolean>(() => {
    const prev = activeBooking.value;
    if (!prev) return true;

    const currentPayout = isUnavailable.value ? 0 : Number(form.value.payout) || 0;
    return (
        form.value.propertyId !== prev.propertyId ||
        form.value.bookingId.trim() !== prev.bookingId ||
        form.value.guestName.trim() !== prev.guestName ||
        form.value.checkIn !== prev.checkIn ||
        form.value.checkOut !== prev.checkOut ||
        currentPayout !== (Number(prev.payout) || 0) ||
        form.value.listing !== prev.listing ||
        form.value.status !== prev.status ||
        form.value.notes.trim() !== (prev.notes || '')
    );
});

watch(
    () => isOpen.value,
    (open) => {
        if (!open) return;
        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;
        activeBooking.value = bookingToEdit;
        form.value = createFormState(bookingToEdit);
    },
    { immediate: true, flush: 'sync' }
);

function createFormState(source: Booking | null): BookingFormState {
    const propertyId =
        source?.propertyId || (currentProperty && currentProperty !== 'all' ? currentProperty : '');

    return {
        propertyId,
        bookingId: source?.bookingId || '',
        guestName: source?.guestName || '',
        checkIn: source?.checkIn || checkInDate || getCurrentDate(),
        checkOut: source?.checkOut || '',
        nights: source?.nights || 1,
        payout: source?.payout || '',
        listing: source?.listing || '',
        status: source?.status || 'Booked',
        notes: source?.notes || '',
    };
}
function handleClosed(): void {
    emit('close');
}
async function handleDeleteBooking(): Promise<void> {
    if (!activeBooking.value || isDeleting.value) return;

    isDeleting.value = true;
    try {
        const deleted = await deleteBooking(activeBooking.value);
        if (deleted) {
            isOpen.value = false;
            emit('close');
        }
    } finally {
        isDeleting.value = false;
    }
}
function handleSubmit(): void {
    if (isBusy.value) return;

    if (activeBooking.value && !isDirty.value) {
        isOpen.value = false;
        emit('close');
        return;
    }

    hasAttemptedSubmit.value = true;
    if (hasValidationErrors.value) {
        submitAttemptCount.value += 1;
        return;
    }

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
    <AppModal
        v-model="isOpen"
        size="2xl"
        :title="activeBooking ? 'Edit Booking' : 'New Booking'"
        :busy="isBusy"
        @closed="handleClosed">
        <form
            id="booking-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="handleSubmit">
            <div
                v-if="conflictError"
                class="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-300">
                {{ conflictError }}
            </div>

            <SelectDropdown
                v-model="form.propertyId"
                input-label="Property"
                placeholder="Select property"
                required
                :shake-key="submitAttemptCount"
                :error="fieldErrors.propertyId"
                :options="propertyOptions">
                <template #icon>
                    <House />
                </template>
            </SelectDropdown>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextInput
                    id="bookingId"
                    v-model.trim="form.bookingId"
                    input-label="Booking ID"
                    type="text"
                    placeholder="MHJ-000000"
                    required
                    :shake-key="submitAttemptCount"
                    :error="fieldErrors.bookingId"
                    :disabled="Boolean(activeBooking)">
                    <template #icon>
                        <NotebookTabs />
                    </template>
                </TextInput>
                <TextInput
                    id="guestName"
                    v-model="form.guestName"
                    input-label="Guest Name"
                    type="text"
                    placeholder="Full Name"
                    required
                    :shake-key="submitAttemptCount"
                    :error="fieldErrors.guestName">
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
                        input-label="Stay Dates (Check In → Check Out)"
                        placeholder="Select check-in & check-out dates"
                        required
                        :shake-key="submitAttemptCount"
                        :error="Boolean(conflictError) || fieldErrors.stayDates"
                        :min-date="checkInMinDate" />
                </div>
                <div class="relative">
                    <span
                        class="pointer-events-none absolute top-0 left-3.5 origin-left -translate-y-1/2 scale-[0.82] bg-zinc-900 px-1 text-[12px] font-medium text-zinc-400">
                        Nights
                    </span>
                    <div
                        class="flex h-9 w-full items-center rounded-md border border-white/10 bg-zinc-900 px-3 pt-0.5 font-mono text-[12.5px] text-zinc-200 shadow-md">
                        {{ form.nights }}
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <SelectDropdown
                    v-model="form.listing"
                    input-label="Channel"
                    placeholder="Select channel"
                    required
                    :shake-key="submitAttemptCount"
                    :error="fieldErrors.listing"
                    :options="LISTING_OPTIONS">
                    <template #icon>
                        <PackagePlus />
                    </template>
                </SelectDropdown>
                <SelectDropdown
                    v-model="form.status"
                    input-label="Status"
                    placeholder="Select status"
                    :shake-key="submitAttemptCount"
                    :options="STATUS_OPTIONS">
                    <template #icon>
                        <Tag />
                    </template>
                </SelectDropdown>
                <div v-if="!isUnavailable">
                    <TextInput
                        id="payout"
                        v-model.number="form.payout"
                        input-label="Payout"
                        type="number"
                        :min="isUnavailable ? 0 : 1"
                        placeholder="100.000"
                        :shake-key="submitAttemptCount"
                        :required="!isUnavailable"
                        :error="fieldErrors.payout">
                        <template #icon>
                            <BanknoteCheck :size="17" />
                        </template>
                        <template #suffix>
                            <span
                                v-if="hasExistingPayout"
                                class="rounded-xs bg-emerald-400/10 px-1 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                                PAID
                            </span>
                        </template>
                    </TextInput>
                    <div
                        v-if="ownerPayoutDisplay"
                        class="mx-1.5 mt-1 -mb-3 flex items-center justify-between font-mono text-[10px]">
                        <p>Owner payout:</p>
                        <p class="font-semibold text-lime-400">
                            {{ formatIDR(ownerPayoutDisplay) }}
                        </p>
                    </div>
                </div>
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
                :class="activeBooking ? 'justify-between' : 'justify-end'">
                <AppButton
                    v-if="activeBooking"
                    class="-ml-2"
                    label="Delete booking"
                    variant="text"
                    color="rose"
                    :disabled="isBusy"
                    @click="handleDeleteBooking">
                    <template #icon>
                        <Trash />
                    </template>
                </AppButton>

                <div class="flex items-center gap-2">
                    <AppButton
                        label="Cancel"
                        variant="text"
                        :disabled="isBusy"
                        @click="close" />
                    <AppButton
                        form="booking-form"
                        type="submit"
                        :disabled="isBusy"
                        :label="
                            saving ? 'Saving...' : activeBooking ? 'Update Booking' : 'Save Booking'
                        ">
                        <template
                            v-if="saving"
                            #icon>
                            <span
                                class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-zinc-900 border-t-transparent" />
                        </template>
                    </AppButton>
                </div>
            </div>
        </template>
    </AppModal>
</template>
