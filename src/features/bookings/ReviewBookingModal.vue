<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { toast } from 'vue-toastflow';
import { Coins, Hash, House, IdCard, Trash, X } from '@lucide/vue';
import { useAppAutoSync } from '@/composables/useAppAutoSync';
import { useBookingSync } from '@/composables/useBookingSync';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useGoogleSheets, type DeleteSheetRowOptions } from '@/composables/useGoogleSheets';
import { getPropertyConfig } from '@/config/properties';
import { useBookingStore } from '@/stores/useBookingStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { useStagingStore } from '@/stores/useStagingStore';
import type { BookingChannel, BookingPayload, StagedBooking } from '@/types/booking';
import type { PropertyId } from '@/types/property';
import type { SyncLogEntry } from '@/types/sync';
import { calculateNights } from '@/utils/date';
import { calculateOwnerPayout } from '@/utils/finance';
import { sanitizeDoorCode } from '@/utils/lockbox';
import { formatIDR } from '@/utils/money';
import { pluralize } from '@/utils/pluralize';

import AppButton from '@/components/ui/AppButton.vue';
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
useEscapeKey(closeModal, {
    enabled: () => isOpen.value && Boolean(booking),
    disabled: () => isProcessing.value,
});

const isProcessing = ref<boolean>(false);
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

const propertyOptions = computed<OptionItem[]>(() => {
    const options: OptionItem[] = sortedProperties.value.map((property) => ({
        label: property.name.replace(/^Mai House (?:Jogja|Bali) - /, ''),
        value: property.id,
    }));

    const currentId = form.value.propertyId;
    if (currentId && !options.some((opt) => opt.value === currentId)) {
        options.unshift({
            label: currentId,
            value: currentId,
        });
    }

    return options;
});
const isBookingDotCom = computed<boolean>(() => form.value.listing === 'Booking.com');
const effectivePayout = computed<number>(() => {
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

watch(
    () => booking,
    (item) => {
        if (item) {
            form.value = createFormState(item);
        }
    },
    { immediate: true }
);

function closeModal(): void {
    if (isProcessing.value) return;
    isOpen.value = false;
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

    if (!form.value.checkIn || !form.value.checkOut || !form.value.guestName.trim()) {
        toast.error({
            title: 'Missing Information',
            description: 'Please fill out required dates and guest details.',
        });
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
    <Teleport to="body">
        <transition
            enter-active-class="transition ease-out duration-150"
            enter-from-class="opacity-0"
            enter-to-class="opacity-100"
            leave-active-class="transition ease-in duration-100"
            leave-from-class="opacity-100"
            leave-to-class="opacity-0">
            <div
                v-if="isOpen && booking"
                class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-mist-950/75 p-4 backdrop-blur-xs">
                <div
                    class="w-full max-w-2xl animate-in space-y-4 rounded-md border border-mist-800 bg-mist-900 p-5 shadow-lg duration-150 zoom-in-95 fade-in">
                    <div
                        class="-mt-5 -mr-5 -ml-5 flex items-center justify-between rounded-t-md border-b border-mist-800 bg-mist-950/60 p-4">
                        <div>
                            <div class="flex items-center gap-2">
                                <h2 class="text-base font-semibold">
                                    Review &amp; Approve Reservation
                                </h2>
                                <span
                                    v-if="formHasConflict"
                                    class="rounded border border-rose-500/30 bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                                    Conflict Detected
                                </span>
                            </div>
                            <p class="mt-0.5 text-xs text-mist-400">
                                Verify dates, channel payout, and commit directly to active property
                                records.
                            </p>
                        </div>
                        <AppButton
                            variant="icon"
                            :disabled="isProcessing"
                            @click="closeModal">
                            <template #icon>
                                <X />
                            </template>
                        </AppButton>
                    </div>

                    <form
                        class="space-y-4 text-xs"
                        @submit.prevent="handleApprove">
                        <!-- Target Property & Channel -->
                        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <SelectDropdown
                                v-model="form.propertyId"
                                input-label="Property"
                                placeholder="Select property"
                                :options="propertyOptions">
                                <template #icon>
                                    <House />
                                </template>
                            </SelectDropdown>

                            <SelectDropdown
                                v-model="form.listing"
                                input-label="Channel"
                                placeholder="Select channel"
                                :options="LISTING_OPTIONS" />
                        </div>

                        <!-- Booking ID & Guest Name -->
                        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <TextInput
                                id="reviewBookingId"
                                v-model.trim="form.bookingId"
                                input-label="Booking ID / Ref"
                                type="text"
                                placeholder="MHJ-000000"
                                required>
                                <template #icon>
                                    <Hash />
                                </template>
                            </TextInput>

                            <TextInput
                                id="reviewGuestName"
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

                        <!-- Stay Dates & Nights -->
                        <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div class="sm:col-span-2">
                                <DatePicker
                                    v-model="stayDates"
                                    mode="range"
                                    input-label="Stay Dates (Check In → Check Out)"
                                    placeholder="Select check-in & check-out dates" />
                            </div>

                            <div>
                                <span class="mb-1 block text-xs font-medium text-mist-400">
                                    Nights
                                </span>
                                <div
                                    class="flex h-9.5 items-center rounded-md border border-mist-800 bg-mist-950/50 px-3 font-mono text-xs text-mist-200 select-none">
                                    {{ pluralize(form.nights, 'night') }}
                                </div>
                            </div>
                        </div>

                        <!-- Channel Payout & 15% Owner Cut -->
                        <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                                <TextInput
                                    id="reviewPayout"
                                    v-model.number="form.payout"
                                    :input-label="
                                        isBookingDotCom ? 'Gross Price from Extranet' : 'Payout'
                                    "
                                    type="number"
                                    min="0"
                                    placeholder="1.000.000"
                                    required>
                                    <template #icon>
                                        <Coins />
                                    </template>
                                </TextInput>

                                <p
                                    v-if="isBookingDotCom && form.payout"
                                    class="mt-1 font-mono text-[11px] font-semibold text-lime-400">
                                    Host Net (-{{ BOOKING_COM_COMMISSION_PCT }}%): {{ formatIDR(effectivePayout) }}
                                </p>
                            </div>

                            <div>
                                <label class="mb-1 block text-xs font-medium text-mist-400">
                                    Owner Payout
                                </label>
                                <div
                                    class="flex h-9.5 items-center justify-between rounded-md border border-mist-800 bg-mist-950/50 px-3 font-mono text-sm font-semibold text-mist-300 select-none">
                                    <span class="text-xs">{{ formatIDR(ownerPayoutDisplay) }}</span>
                                    <span class="text-[12px] font-normal text-mist-400">
                                        15% share
                                    </span>
                                </div>
                            </div>
                        </div>

                        <!-- Notes -->
                        <TextInput
                            id="reviewNotes"
                            v-model.trim="form.notes"
                            input-label="Notes"
                            type="text"
                            placeholder="Special requests, arrival notes..." />

                        <!-- Overlap Conflict Alert -->
                        <div
                            v-if="formHasConflict"
                            class="rounded-md border border-rose-500/30 bg-rose-950/20 p-2.5 text-xs text-rose-300">
                            <strong>Warning:</strong> Selected dates overlap with an existing
                            confirmed reservation in local records.
                        </div>

                        <!-- Actions -->
                        <div
                            class="flex items-center justify-between border-t border-mist-800 pt-3">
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
                                    @click="closeModal" />
                                <AppButton
                                    type="submit"
                                    :disabled="isProcessing"
                                    label="Approve Reservation">
                                    <template
                                        v-if="isProcessing"
                                        #icon>
                                        <span
                                            class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-mist-900 border-t-transparent" />
                                    </template>
                                    <span v-if="isProcessing">Processing..</span>
                                </AppButton>
                            </div>
                        </div>
                    </form>
                </div>
            </div>
        </transition>
    </Teleport>
</template>
