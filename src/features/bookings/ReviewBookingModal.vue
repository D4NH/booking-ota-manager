<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { toast } from 'vue-toastflow';
import { BanknoteCheck, NotebookTabs, House, IdCard, Trash, PackagePlus } from '@lucide/vue';
import { useAppAutoSync } from '@/composables/useAppAutoSync';
import { useBookingSync } from '@/composables/useBookingSync';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { getPropertyConfig } from '@/config/properties';
import { useBookingStore } from '@/stores/useBookingStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { useStagingStore } from '@/stores/useStagingStore';
import type { BookingChannel, BookingPayload, StagedBooking } from '@/types/booking';
import type { PropertyId } from '@/types/property';
import type { SyncLogEntry, DeleteSheetRowOptions } from '@/types/sync';
import { calculateNights } from '@/utils/date';
import { calculateOwnerPayout } from '@/utils/finance';
import { sanitizeDoorCode } from '@/utils/lockbox';
import { formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface OptionItem {
    label: string;
    value: string;
}

interface FormState {
    propertyId: PropertyId;
    bookingId: string;
    guestName: string;
    checkIn: string;
    checkOut: string;
    nights: number;
    payout: number | '';
    listing: BookingChannel;
    notes: string;
}

interface ReviewFieldErrors {
    propertyId: string;
    bookingId: string;
    guestName: string;
    stayDates: string;
    listing: string;
    payout: string;
}

interface Props {
    booking?: StagedBooking | null;
    stagingSpreadsheetId: string;
}

interface StagedActionConfig {
    countKey: 'importedCount' | 'deletedCount';
    fallbackError: string;
    toast: {
        loadingTitle: string;
        loadingDescription: string;
        successTitle: string;
        successDescription: (item: StagedBooking) => string;
        errorTitle: string;
    };
    execute: (item: StagedBooking) => Promise<SyncLogEntry>;
    onSuccess: (item: StagedBooking) => void;
}

const LISTING_OPTIONS: OptionItem[] = [
    { label: 'Agoda.com', value: 'Agoda.com' },
    { label: 'Airbnb', value: 'Airbnb' },
    { label: 'Booking.com', value: 'Booking.com' },
    { label: 'Tiket.com', value: 'Tiket.com' },
    { label: 'Trip.com', value: 'Trip.com' },
    { label: 'Unavailable', value: 'Unavailable' },
    { label: 'Whatsapp', value: 'Whatsapp' },
];
const BOOKING_COM_COMMISSION_RATE = 0.192;
const BOOKING_COM_COMMISSION_PCT = Number((BOOKING_COM_COMMISSION_RATE * 100).toFixed(1));
const STAGING_SHEET_NAME = 'Sheet1';
const RESERVATION_EMAIL_LABEL = 'Reservation';
const GROSS_BDC_TAG_REGEX = /\[Gross:.*?BDC\]/i;
const GROSS_BDC_DEDUPE_REGEX = /(\[Gross:.*?BDC\]\s*)+/gi;

const { booking = null, stagingSpreadsheetId } = defineProps<Props>();
const emit = defineEmits<{
    approved: [bookingId: string];
    rejected: [bookingId: string];
}>();
const isOpen = defineModel<boolean>({ default: false });

const { logSyncEvent } = useAppAutoSync();
const bookingStore = useBookingStore();
const propertyStore = usePropertyStore();
const stagingStore = useStagingStore();
const { sortedProperties } = storeToRefs(propertyStore);
const { saveBooking } = useBookingSync();
const { deleteSheetRowById } = useGoogleSheets();

const isProcessing = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);
const form = ref<FormState>({
    propertyId: 'piyungan',
    bookingId: '',
    guestName: '',
    checkIn: '',
    checkOut: '',
    nights: 1,
    payout: '',
    listing: 'Airbnb',
    notes: '',
});

const isVisible = computed<boolean>({
    get: (): boolean => isOpen.value && Boolean(booking),
    set: (val: boolean): void => {
        isOpen.value = val;
    },
});
const propertyOptions = computed<OptionItem[]>(() => {
    const options: OptionItem[] = sortedProperties.value.map((property) => ({
        label: property.name.replace(/^Mai House (?:Jogja|Bali) - /, ''),
        value: property.id,
    }));

    const currentId = form.value.propertyId;
    if (currentId && !options.some((opt) => opt.value === currentId)) {
        options.unshift({ label: currentId, value: currentId });
    }

    return options;
});
const isBookingDotCom = computed<boolean>(() => form.value.listing === 'Booking.com');
const isUnavailable = computed<boolean>(() => form.value.listing === 'Unavailable');
const effectivePayout = computed<number>(() => {
    if (isUnavailable.value) return 0;
    const raw = Number(form.value.payout) || 0;
    if (isBookingDotCom.value && raw > 0) {
        return Math.round(raw * (1 - BOOKING_COM_COMMISSION_RATE));
    }
    return raw;
});
const ownerPayoutDisplay = computed<number>(() => calculateOwnerPayout(effectivePayout.value));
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
const formHasConflict = computed<boolean>(() => {
    if (!form.value.propertyId || !form.value.checkIn || !form.value.checkOut) return false;
    return Boolean(
        bookingStore.hasDateConflict(
            form.value.propertyId,
            form.value.checkIn,
            form.value.checkOut,
            form.value.bookingId
        )
    );
});
const fieldErrors = computed<ReviewFieldErrors>(() => {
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
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));

watch(
    () => [isOpen.value, booking] as const,
    ([open, item]) => {
        if (!open || !item) return;
        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;
        form.value = createFormState(item);
    },
    { immediate: true, flush: 'sync' }
);

function createFormState(item: StagedBooking): FormState {
    return {
        propertyId: item.propertyId || 'piyungan',
        bookingId: item.bookingId || '',
        listing: item.listing || 'Airbnb',
        guestName: item.guestName || '',
        checkIn: item.checkIn || '',
        checkOut: item.checkOut || '',
        nights:
            item.nights ||
            (item.checkIn && item.checkOut ? calculateNights(item.checkIn, item.checkOut) : 1),
        payout: item.payout || '',
        notes: item.notes || '',
    };
}
function buildApprovalNotes(rawNotes: string, rawPayout: number, isBdc: boolean): string {
    let notes = rawNotes.trim();
    if (isBdc && rawPayout > 0 && !GROSS_BDC_TAG_REGEX.test(notes)) {
        const grossTag = `[Gross: ${formatIDR(Math.round(rawPayout))} | -${BOOKING_COM_COMMISSION_PCT}% BDC]`;
        notes = notes ? `${grossTag} ${notes}` : grossTag;
    }
    return notes.replace(GROSS_BDC_DEDUPE_REGEX, '$1').trim();
}
function resolveFormIdentity(item: StagedBooking): {
    bookingId: string;
    guestName: string;
    propertyId: PropertyId;
} {
    return {
        bookingId: form.value.bookingId.trim() || item.bookingId,
        guestName: form.value.guestName.trim() || item.guestName,
        propertyId: form.value.propertyId,
    };
}
async function finalizeStagedBooking(
    item: StagedBooking,
    deleteOptions: DeleteSheetRowOptions = {}
): Promise<void> {
    await deleteSheetRowById(stagingSpreadsheetId, item.id, {
        sheetName: STAGING_SHEET_NAME,
        ...deleteOptions,
    });
    await stagingStore.archiveBookingEmail(item.bookingId, RESERVATION_EMAIL_LABEL);
    await stagingStore.removeStagedBookingLocally(item.id);
}
async function runStagedAction(config: StagedActionConfig): Promise<void> {
    if (isProcessing.value || !booking) return;

    isProcessing.value = true;
    const targetItem = booking;
    const startedAt = Date.now();

    try {
        await toast.loading(
            async () => {
                const logEntry = await config.execute(targetItem);
                logSyncEvent({
                    scope: 'bookings',
                    success: true,
                    durationMs: Date.now() - startedAt,
                    [config.countKey]: 1,
                    logs: [logEntry],
                });
                config.onSuccess(targetItem);
                isOpen.value = false;
            },
            {
                loading: {
                    title: config.toast.loadingTitle,
                    description: config.toast.loadingDescription,
                },
                success: {
                    title: config.toast.successTitle,
                    description: config.toast.successDescription(targetItem),
                },
                error: (err: unknown) => ({
                    title: config.toast.errorTitle,
                    description: err instanceof Error ? err.message : config.fallbackError,
                }),
            }
        );
    } catch (err: unknown) {
        logSyncEvent({
            scope: 'bookings',
            success: false,
            durationMs: Date.now() - startedAt,
            errorMessage: err instanceof Error ? err.message : config.fallbackError,
            logs: [{ type: 'error', ...resolveFormIdentity(targetItem) }],
        });
    } finally {
        isProcessing.value = false;
    }
}
async function handleApprove(): Promise<void> {
    if (isProcessing.value || !booking) return;

    hasAttemptedSubmit.value = true;
    if (hasValidationErrors.value) {
        submitAttemptCount.value += 1;
        return;
    }

    const guestName = form.value.guestName.trim();
    const listing = form.value.listing;

    await runStagedAction({
        countKey: 'importedCount',
        fallbackError: 'Operation failed.',
        toast: {
            loadingTitle: 'Approving Reservation...',
            loadingDescription: `Committing ${guestName} to Google Sheets and confirming calendar block.`,
            successTitle: 'Booking Approved',
            successDescription: () => `${guestName} (${listing}) confirmed successfully.`,
            errorTitle: 'Approval Failed',
        },
        execute: async (targetItem) => {
            const { bookingId, propertyId } = resolveFormIdentity(targetItem);
            const finalNotes = buildApprovalNotes(
                form.value.notes,
                Number(form.value.payout) || 0,
                isBookingDotCom.value
            );
            const doorCode = sanitizeDoorCode(
                targetItem.doorCode,
                bookingId,
                form.value.checkIn,
                listing
            );

            const payload: BookingPayload = {
                propertyId,
                bookingId,
                listing,
                guestName,
                checkIn: form.value.checkIn,
                checkOut: form.value.checkOut,
                nights: Number(form.value.nights) || 1,
                payout: effectivePayout.value,
                ownerPayout: ownerPayoutDisplay.value,
                status: 'Booked',
                notes: finalNotes || undefined,
                calendarEventId: targetItem.calendarEventId,
                doorCode,
            };

            await saveBooking(payload, null, { silent: true });
            await finalizeStagedBooking(targetItem);

            return {
                type: 'imported',
                bookingId: payload.bookingId,
                guestName: payload.guestName,
                propertyId: payload.propertyId,
            };
        },
        onSuccess: (targetItem) => emit('approved', targetItem.bookingId),
    });
}
async function handleReject(): Promise<void> {
    if (isProcessing.value || !booking) return;

    const confirmed = window.confirm(
        `Reject incoming booking ${booking.bookingId} (${booking.guestName})? This will delete the staging row and remove the calendar block.`
    );
    if (!confirmed) return;

    await runStagedAction({
        countKey: 'deletedCount',
        fallbackError: 'Delete failed.',
        toast: {
            loadingTitle: 'Rejecting Booking...',
            loadingDescription: 'Removing from staging queue and clearing calendar block.',
            successTitle: 'Booking Dismissed',
            successDescription: (item) => `${item.bookingId} rejected and removed.`,
            errorTitle: 'Rejection Failed',
        },
        execute: async (targetItem) => {
            const calendarId = getPropertyConfig(targetItem.propertyId)?.calendarId;
            await finalizeStagedBooking(targetItem, {
                calendarId,
                calendarEventId: targetItem.calendarEventId,
            });

            return {
                type: 'deleted',
                bookingId: targetItem.bookingId,
                guestName: targetItem.guestName,
                propertyId: targetItem.propertyId,
            };
        },
        onSuccess: (targetItem) => emit('rejected', targetItem.bookingId),
    });
}
</script>

<template>
    <AppModal
        v-model="isVisible"
        title="Review & Approve Reservation"
        subtitle="Verify dates, channel payout, and commit directly to active property records."
        :busy="isProcessing">
        <template #title-badge>
            <span
                v-if="formHasConflict"
                class="rounded border border-rose-500/30 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                Conflict Detected
            </span>
        </template>

        <form
            id="review-booking-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="handleApprove">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectDropdown
                    v-model="form.propertyId"
                    input-label="Property"
                    placeholder="Select property"
                    required
                    :error="fieldErrors.propertyId"
                    :shake-key="submitAttemptCount"
                    :options="propertyOptions">
                    <template #icon>
                        <House />
                    </template>
                </SelectDropdown>

                <SelectDropdown
                    v-model="form.listing"
                    input-label="Channel"
                    placeholder="Select channel"
                    required
                    :error="fieldErrors.listing"
                    :shake-key="submitAttemptCount"
                    :options="LISTING_OPTIONS">
                    <template #icon>
                        <PackagePlus />
                    </template>
                </SelectDropdown>
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextInput
                    id="reviewBookingId"
                    v-model.trim="form.bookingId"
                    input-label="Booking ID"
                    type="text"
                    placeholder="MHJ-000000"
                    required
                    :error="fieldErrors.bookingId"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <NotebookTabs />
                    </template>
                </TextInput>

                <TextInput
                    id="reviewGuestName"
                    v-model="form.guestName"
                    input-label="Guest Name"
                    type="text"
                    placeholder="Full Name"
                    required
                    :error="fieldErrors.guestName"
                    :shake-key="submitAttemptCount">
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
                        :error="formHasConflict || fieldErrors.stayDates"
                        :shake-key="submitAttemptCount" />
                </div>

                <div class="relative">
                    <span
                        class="pointer-events-none absolute top-0 left-3.5 origin-left -translate-y-1/2 scale-[0.82] bg-zinc-900 px-1 text-[12px] font-medium text-zinc-400">
                        Nights
                    </span>
                    <div
                        class="flex h-9 w-full items-center rounded-md border border-white/10 bg-zinc-900 px-2.5 pt-0.5 font-mono text-[12.5px] text-zinc-200 shadow-md">
                        {{ form.nights }}
                    </div>
                </div>
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                    <TextInput
                        id="reviewPayout"
                        v-model.number="form.payout"
                        :input-label="isBookingDotCom ? 'Gross Price from Extranet' : 'Payout'"
                        type="number"
                        :min="isUnavailable ? 0 : 1"
                        placeholder="1000000"
                        :required="!isUnavailable"
                        :error="fieldErrors.payout"
                        :shake-key="submitAttemptCount">
                        <template #icon>
                            <BanknoteCheck :size="17" />
                        </template>
                    </TextInput>

                    <p
                        v-if="isBookingDotCom && form.payout"
                        class="mt-1 font-mono text-[11px] font-semibold text-lime-400">
                        Host Net (-{{ BOOKING_COM_COMMISSION_PCT }}%):
                        {{ formatIDR(effectivePayout) }}
                    </p>
                </div>

                <div class="relative">
                    <span
                        class="pointer-events-none absolute top-0 left-3.5 origin-left -translate-y-1/2 scale-[0.82] bg-zinc-900 px-1 text-[12px] font-medium text-zinc-400">
                        Owner Payout
                    </span>
                    <div
                        class="flex h-9 items-center justify-between rounded-md border border-white/10 bg-zinc-900 px-3 font-mono text-xs font-semibold text-zinc-300 shadow-md select-none">
                        <span>{{ formatIDR(ownerPayoutDisplay) }}</span>
                        <span class="font-normal text-zinc-400">15% share</span>
                    </div>
                </div>
            </div>

            <TextInput
                id="reviewNotes"
                v-model.trim="form.notes"
                input-label="Notes"
                type="text"
                placeholder="Special requests, arrival notes..." />

            <div
                v-if="formHasConflict"
                class="rounded-md border border-rose-500/30 bg-rose-950/20 p-2.5 text-xs text-rose-300">
                <strong>Warning:</strong> Selected dates overlap with an existing confirmed
                reservation in local records.
            </div>
        </form>

        <template #footer="{ close }">
            <div class="flex items-center justify-between gap-2">
                <AppButton
                    label="Reject & Discard"
                    class="-ml-2"
                    variant="text"
                    color="rose"
                    :disabled="isProcessing"
                    @click="handleReject">
                    <template #icon>
                        <Trash />
                    </template>
                </AppButton>

                <div class="flex items-center gap-2">
                    <AppButton
                        label="Cancel"
                        variant="text"
                        :disabled="isProcessing"
                        @click="close" />
                    <AppButton
                        form="review-booking-form"
                        type="submit"
                        :disabled="isProcessing"
                        :label="isProcessing ? 'Processing...' : 'Approve Reservation'">
                        <template
                            v-if="isProcessing"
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
