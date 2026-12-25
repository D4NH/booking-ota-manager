import { useAppAutoSync } from '@/composables/useAppAutoSync';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { useModalStore } from '@/stores/useModalStore';
import type { Booking, BookingPayload } from '@/types/booking';
import type { BookingChangeDiff } from '@/types/sync';
import { getCurrentDate } from '@/utils/date';
import { calculateOwnerPayout, hasOwnerPayoutForBooking } from '@/utils/finance';
import { runWithToast } from '@/utils/toast';

export type SaveBookingOutcome = 'saved' | 'transfer_opened' | 'failed';

function hasNonStatusBookingChanges(prev: Booking, next: BookingPayload): boolean {
    return (
        prev.propertyId !== next.propertyId ||
        prev.bookingId !== next.bookingId ||
        prev.guestName !== next.guestName ||
        prev.checkIn !== next.checkIn ||
        prev.checkOut !== next.checkOut ||
        Number(prev.payout) !== Number(next.payout) ||
        prev.listing !== next.listing ||
        (prev.notes || '') !== (next.notes || '') ||
        (prev.doorCode || '') !== (next.doorCode || '')
    );
}

const TRACKED_BOOKING_FIELDS: readonly (keyof Booking)[] = [
    'propertyId',
    'bookingId',
    'listing',
    'guestName',
    'checkIn',
    'checkOut',
    'nights',
    'payout',
    'ownerPayout',
    'status',
    'notes',
    'doorCode',
];
const NUMERIC_BOOKING_FIELDS: ReadonlySet<keyof Booking> = new Set([
    'nights',
    'payout',
    'ownerPayout',
]);

function normalizeValue(value: unknown): string {
    if (value === undefined || value === null) return '';
    return String(value).trim();
}

function computeBookingDiffs(prev: Booking, next: Booking): BookingChangeDiff[] {
    const diffs: BookingChangeDiff[] = [];
    for (const field of TRACKED_BOOKING_FIELDS) {
        const oldVal = prev[field];
        const newVal = next[field];
        if (NUMERIC_BOOKING_FIELDS.has(field)) {
            const oldNum = Number(oldVal) || 0;
            const newNum = Number(newVal) || 0;
            if (oldNum !== newNum) {
                diffs.push({ field, oldValue: oldNum, newValue: newNum });
            }
        } else if (normalizeValue(oldVal) !== normalizeValue(newVal)) {
            diffs.push({ field, oldValue: oldVal ?? '', newValue: newVal ?? '' });
        }
    }
    return diffs;
}

export function useBookingSync() {
    const bookingStore = useBookingStore();
    const { appendSheetRow, updateSheetRowById, deleteSheetRowById } = useGoogleSheets();
    const { logSyncEvent, beginMutation } = useAppAutoSync();
    const financeStore = useFinanceStore();
    const modalStore = useModalStore();

    async function saveBookingWithPayoutCheck(
        payload: BookingPayload,
        previous?: Booking | null
    ): Promise<SaveBookingOutcome> {
        const ownerAmount = payload.ownerPayout ?? calculateOwnerPayout(payload.payout);
        const shouldPromptTransfer =
            payload.status === 'Completed' &&
            payload.listing !== 'Unavailable' &&
            previous?.status !== 'Completed' &&
            ownerAmount > 0 &&
            !hasOwnerPayoutForBooking(financeStore.sheetPropertyFinances, payload.bookingId);

        if (shouldPromptTransfer) {
            let targetBooking: Booking | null = previous ?? null;

            if (!previous || hasNonStatusBookingChanges(previous, payload)) {
                const holdStatus: Booking['status'] =
                    previous && previous.status !== 'Completed'
                        ? previous.status
                        : 'Waiting for payout';
                const saved = await saveBooking({ ...payload, status: holdStatus }, previous);
                if (!saved) return 'failed';

                targetBooking =
                    bookingStore.bookings.find(
                        (b) =>
                            (previous?.id && b.id === previous.id) ||
                            (b.bookingId === payload.bookingId &&
                                b.propertyId === payload.propertyId)
                    ) ??
                    previous ??
                    null;
            }

            modalStore.openTransferModal(
                {
                    sourcePropertyId: payload.propertyId,
                    targetAccount: 'Split',
                    amount: ownerAmount,
                    date: getCurrentDate(),
                    notes: payload.bookingId,
                },
                targetBooking
            );
            return 'transfer_opened';
        }

        const success = await saveBooking(payload, previous);
        return success ? 'saved' : 'failed';
    }

    async function saveBooking(
        payload: Omit<Booking, 'id' | 'createdAt'>,
        bookingToEdit?: Booking | null,
        options: { silent?: boolean } = {}
    ): Promise<boolean> {
        const isEditing = Boolean(bookingToEdit);
        const startedAt = Date.now();

        const executeAction = async (): Promise<void> => {
            const endMutation = beginMutation();

            try {
                if (bookingToEdit) {
                    await bookingStore.updateBookingWithRemoteSync(
                        { ...bookingToEdit, ...payload },
                        { updateSheetRowById, deleteSheetRowById }
                    );
                    const saved = bookingStore.bookings.find(
                        (b) =>
                            b.id === bookingToEdit.id ||
                            (b.bookingId === payload.bookingId &&
                                b.propertyId === payload.propertyId)
                    );
                    const diffs = computeBookingDiffs(
                        bookingToEdit,
                        saved ?? { ...bookingToEdit, ...payload }
                    );
                    logSyncEvent({
                        scope: 'bookings',
                        trigger: 'manual',
                        success: true,
                        durationMs: Date.now() - startedAt,
                        updatedCount: 1,
                        logs: [
                            {
                                type: 'updated',
                                bookingId: payload.bookingId,
                                guestName: payload.guestName,
                                propertyId: payload.propertyId,
                                diffs: diffs.length > 0 ? diffs : undefined,
                            },
                        ],
                    });
                } else {
                    await bookingStore.addBookingWithRemoteSync(payload, { appendSheetRow });
                    logSyncEvent({
                        scope: 'bookings',
                        trigger: 'manual',
                        success: true,
                        durationMs: Date.now() - startedAt,
                        importedCount: 1,
                        logs: [
                            {
                                type: 'imported',
                                bookingId: payload.bookingId,
                                guestName: payload.guestName,
                                propertyId: payload.propertyId,
                            },
                        ],
                    });
                }
            } catch (err: unknown) {
                const errorMessage = err instanceof Error ? err.message : 'Unknown error';
                logSyncEvent({
                    scope: 'bookings',
                    trigger: 'manual',
                    success: false,
                    durationMs: Date.now() - startedAt,
                    errorMessage,
                    logs: [
                        {
                            type: 'error',
                            bookingId: payload.bookingId,
                            guestName: `${payload.guestName}: ${errorMessage}`,
                            propertyId: payload.propertyId,
                        },
                    ],
                });
                throw err;
            } finally {
                endMutation();
            }
        };

        if (options.silent) {
            try {
                await executeAction();
                return true;
            } catch (err: unknown) {
                console.error('Silent saveBooking failed:', err);
                throw err;
            }
        }

        return runWithToast(executeAction, {
            loadingTitle: isEditing ? 'Updating booking...' : 'Saving booking...',
            loadingDesc: 'Syncing with Google Sheets and database.',
            successTitle: 'Success',
            successDesc: isEditing
                ? 'Booking updated successfully.'
                : 'Booking saved successfully.',
            errorTitle: 'Save failed',
        });
    }
    async function updateBookingStatus(
        booking: Booking,
        newStatus: Booking['status']
    ): Promise<boolean> {
        const startedAt = Date.now();
        return runWithToast(
            async () => {
                const endMutation = beginMutation();
                try {
                    await bookingStore.updateBookingWithRemoteSync(
                        { ...booking, status: newStatus },
                        { updateSheetRowById, deleteSheetRowById }
                    );
                    logSyncEvent({
                        scope: 'bookings',
                        trigger: 'manual',
                        success: true,
                        durationMs: Date.now() - startedAt,
                        updatedCount: 1,
                        logs: [
                            {
                                type: 'updated',
                                bookingId: booking.bookingId,
                                guestName: booking.guestName,
                                propertyId: booking.propertyId,
                                diffs:
                                    booking.status !== newStatus
                                        ? [
                                              {
                                                  field: 'status',
                                                  oldValue: booking.status,
                                                  newValue: newStatus,
                                              },
                                          ]
                                        : undefined,
                            },
                        ],
                    });
                } catch (err: unknown) {
                    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
                    logSyncEvent({
                        scope: 'bookings',
                        trigger: 'manual',
                        success: false,
                        durationMs: Date.now() - startedAt,
                        errorMessage,
                        logs: [
                            {
                                type: 'error',
                                bookingId: booking.bookingId,
                                guestName: `${booking.guestName}: ${errorMessage}`,
                                propertyId: booking.propertyId,
                            },
                        ],
                    });
                    throw err;
                } finally {
                    endMutation();
                }
            },
            {
                loadingTitle: `Marking as ${newStatus}...`,
                loadingDesc: 'Syncing with Google Sheets and database.',
                successTitle: 'Status Updated',
                successDesc: `${booking.guestName} marked as ${newStatus}.`,
                errorTitle: 'Update failed',
            }
        );
    }
    function markBookingComplete(booking: Booking): Promise<boolean> {
        return updateBookingStatus(booking, 'Completed');
    }
    async function deleteBooking(booking: Booking): Promise<boolean> {
        const confirmed = window.confirm(
            `Are you sure you want to delete booking ${booking.bookingId} (${booking.guestName})? This will remove it from Google Sheets & Calendar first.`
        );
        if (!confirmed) return false;

        const startedAt = Date.now();
        return runWithToast(
            async () => {
                const endMutation = beginMutation();
                try {
                    await bookingStore.deleteBookingWithRemoteSync(booking, {
                        deleteSheetRowById,
                    });
                    logSyncEvent({
                        scope: 'bookings',
                        trigger: 'manual',
                        success: true,
                        durationMs: Date.now() - startedAt,
                        deletedCount: 1,
                        logs: [
                            {
                                type: 'deleted',
                                bookingId: booking.bookingId,
                                guestName: booking.guestName,
                                propertyId: booking.propertyId,
                            },
                        ],
                    });
                } catch (err: unknown) {
                    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
                    logSyncEvent({
                        scope: 'bookings',
                        trigger: 'manual',
                        success: false,
                        durationMs: Date.now() - startedAt,
                        errorMessage,
                        logs: [
                            {
                                type: 'error',
                                bookingId: booking.bookingId,
                                guestName: `${booking.guestName}: ${errorMessage}`,
                                propertyId: booking.propertyId,
                            },
                        ],
                    });
                    throw err;
                } finally {
                    endMutation();
                }
            },
            {
                loadingTitle: 'Deleting booking...',
                loadingDesc: `Deleting reservation ${booking.bookingId} from Google Sheets & Calendar...`,
                successTitle: 'Success',
                successDesc: `Booking ${booking.bookingId} deleted from Google Sheets & local database.`,
                errorTitle: 'Delete failed',
            }
        );
    }
    async function clearAllLocalBookings(): Promise<boolean> {
        const confirmed = window.confirm(
            'Are you sure you want to delete ALL local bookings? This cannot be undone.'
        );
        if (!confirmed) return false;

        const startedAt = Date.now();
        const countBefore = bookingStore.bookings.length;
        return runWithToast(
            async () => {
                try {
                    await bookingStore.clearAllLocalBookings();
                    if (countBefore > 0) {
                        logSyncEvent({
                            scope: 'bookings',
                            trigger: 'manual',
                            success: true,
                            durationMs: Date.now() - startedAt,
                            deletedCount: countBefore,
                            logs: [
                                {
                                    type: 'deleted',
                                    bookingId: 'LOCAL-DB',
                                    guestName: `Cleared ${countBefore} local booking(s)`,
                                    propertyId: 'All Properties',
                                },
                            ],
                        });
                    }
                } catch (err: unknown) {
                    const errorMessage = err instanceof Error ? err.message : 'Unknown error';
                    logSyncEvent({
                        scope: 'bookings',
                        trigger: 'manual',
                        success: false,
                        durationMs: Date.now() - startedAt,
                        errorMessage,
                        logs: [
                            {
                                type: 'error',
                                bookingId: 'LOCAL-DB',
                                guestName: `Clear local bookings failed: ${errorMessage}`,
                                propertyId: 'All Properties',
                            },
                        ],
                    });
                    throw err;
                }
            },
            {
                loadingTitle: 'Clearing local data...',
                loadingDesc: 'Removing all local-only bookings.',
                successTitle: 'Cleared',
                successDesc: 'All local bookings have been deleted successfully.',
                errorTitle: 'Clear failed',
            }
        );
    }

    return {
        saveBooking,
        updateBookingStatus,
        markBookingComplete,
        deleteBooking,
        clearAllLocalBookings,
        saveBookingWithPayoutCheck,
    };
}
