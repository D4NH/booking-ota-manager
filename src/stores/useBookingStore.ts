import { shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { db } from '@/db';
import { getPropertyConfig, getPropertySpreadsheetId } from '@/config/properties';
import type { Booking, BookingChannel, BookingPayload, BookingStatus } from '@/types/booking';
import type { PropertyId } from '@/types/property';
import type { SyncLogEntry, SyncResult, BookingChangeDiff } from '@/types/sync';
import { normalizeBookingId } from '@/utils/booking';
import { calculateNights, getCurrentYear } from '@/utils/date';
import { calculateOwnerPayout } from '@/utils/finance';
import {
    generateRandomDoorCode,
    isRandomizedDoorCodeBooking,
    sanitizeDoorCode,
} from '@/utils/lockbox';

const VALID_LISTINGS = new Set<BookingChannel>([
    'Agoda.com',
    'Airbnb',
    'Booking.com',
    'Tiket.com',
    'Trip.com',
    'Whatsapp',
    'Unavailable',
]);
const STATUS_MAP: Record<string, BookingStatus> = {
    booked: 'Booked',
    'checked-in': 'Checked-in',
    'checking-out': 'Checking-out',
    'waiting for payment': 'Waiting for payment',
    'waiting for payout': 'Waiting for payout',
    completed: 'Completed',
    'no show': 'No show',
    unavailable: 'Unavailable',
};

function shouldSyncCalendarForYear(year: number | string | undefined): boolean {
    const targetYear = Number(year) || getCurrentYear();

    return targetYear >= getCurrentYear();
}

export const useBookingStore = defineStore('booking', () => {
    const formatSheetRow = (
        b: BookingPayload & { calendarEventId?: string; doorCode?: string }
    ): (string | number)[] => {
        const payout = Number(b.payout) || 0;
        const ownerPayout = b.ownerPayout ?? calculateOwnerPayout(payout, b.propertyId);
        const status =
            b.status && String(b.status).trim().length > 0 ? String(b.status).trim() : 'Booked';
        const doorCode = b.doorCode ? `'${b.doorCode.replace(/^'+/, '')}` : '';

        return [
            b.bookingId,
            b.listing,
            b.guestName,
            b.checkIn,
            b.checkOut,
            b.nights,
            b.payout,
            ownerPayout > 0 ? ownerPayout : '',
            status,
            b.notes || '',
            b.calendarEventId || '',
            doorCode,
        ];
    };

    const bookings = shallowRef<Booking[]>([]);

    async function loadBookings(): Promise<void> {
        bookings.value = await db.bookings.toArray();
    }

    function hasDateConflict(
        propertyId: PropertyId,
        checkIn: string,
        checkOut: string,
        excludeBookingId?: string
    ): Booking | null {
        if (!checkIn || !checkOut || checkIn >= checkOut) return null;

        const targetBookings = bookings.value.filter(
            (b) =>
                b.propertyId === propertyId &&
                b.status !== 'Unavailable' &&
                b.bookingId !== excludeBookingId
        );

        const conflict = targetBookings.find((b) => checkIn < b.checkOut && checkOut > b.checkIn);
        return conflict || null;
    }

    async function addBooking(payload: BookingPayload): Promise<Booking> {
        const newId =
            typeof crypto !== 'undefined' && crypto.randomUUID
                ? crypto.randomUUID()
                : `${payload.propertyId}-${payload.bookingId}-${Date.now()}`;
        const calculatedNights = calculateNights(payload.checkIn, payload.checkOut);
        const doorCode = sanitizeDoorCode(
            payload.doorCode,
            payload.bookingId,
            payload.checkIn,
            payload.listing
        );
        const newBooking: Booking = {
            ...payload,
            nights: calculatedNights,
            doorCode,
            id: newId,
            createdAt: new Date().toISOString(),
        };

        await db.bookings.add(newBooking);
        bookings.value = [...bookings.value, newBooking];
        return newBooking;
    }
    async function updateBooking(updated: Booking): Promise<void> {
        const recordToPut = {
            ...updated,
            nights: calculateNights(updated.checkIn, updated.checkOut),
        };

        if (!recordToPut.id) {
            const existing = bookings.value.find(
                (b) => b.bookingId === updated.bookingId && b.propertyId === updated.propertyId
            );
            recordToPut.id =
                existing?.id || `${updated.propertyId}-${updated.bookingId}-${Date.now()}`;
        }

        await db.bookings.put(recordToPut);

        const index = bookings.value.findIndex((b) => b.id === recordToPut.id);
        if (index !== -1) {
            bookings.value = bookings.value.map((b, i) => (i === index ? recordToPut : b));
        } else {
            bookings.value = [...bookings.value, recordToPut];
        }
    }
    async function deleteBooking(idOrBookingId: string): Promise<void> {
        if (!idOrBookingId) return;

        const target = bookings.value.find(
            (b) => b.id === idOrBookingId || b.bookingId === idOrBookingId
        );

        const targetId = target?.id || idOrBookingId;
        await db.bookings.delete(targetId);

        bookings.value = bookings.value.filter(
            (b) => b.id !== targetId && b.bookingId !== targetId
        );
    }

    async function clearAllLocalBookings(): Promise<void> {
        await db.bookings.clear();
        await loadBookings();
    }

    function resolvePropertySyncTargets(
        propertyId: PropertyId,
        year: number,
        options: { requireCalendar?: boolean } = {}
    ): { targetSheetId: string; targetCalendarId?: string } {
        const targetSheetId = getPropertySpreadsheetId(propertyId, year)?.trim();
        if (!targetSheetId) {
            throw new Error(`Missing Google Sheets config for property "${propertyId}" (${year}).`);
        }

        const shouldSyncCalendar = shouldSyncCalendarForYear(year);
        const targetCalendarId = getPropertyConfig(propertyId)?.calendarId?.trim();
        const requireCalendar = options.requireCalendar ?? true;

        if (shouldSyncCalendar && requireCalendar && !targetCalendarId) {
            throw new Error(
                `Missing calendarId for property "${propertyId}" in the Finance Tracker "Properties" tab.`
            );
        }

        return {
            targetSheetId,
            targetCalendarId: shouldSyncCalendar ? targetCalendarId || undefined : undefined,
        };
    }

    async function addBookingWithRemoteSync(
        payload: BookingPayload,
        sheetsApi: {
            appendSheetRow: (
                spreadsheetId: string,
                values: (string | number)[],
                range?: string,
                calendarId?: string
            ) => Promise<string>;
        }
    ): Promise<void> {
        const bookingYear = Number(payload.checkIn?.slice(0, 4)) || Number(getCurrentYear());
        const { targetSheetId, targetCalendarId } = resolvePropertySyncTargets(
            payload.propertyId,
            bookingYear
        );
        const nights = calculateNights(payload.checkIn, payload.checkOut);
        const doorCode = payload.doorCode
            ? sanitizeDoorCode(
                  payload.doorCode,
                  payload.bookingId,
                  payload.checkIn,
                  payload.listing
              )
            : isRandomizedDoorCodeBooking(payload.bookingId, payload.listing)
              ? generateRandomDoorCode()
              : sanitizeDoorCode(undefined, payload.bookingId, payload.checkIn, payload.listing);
        const payloadWithMeta = { ...payload, nights, doorCode };
        const calendarEventId = await sheetsApi.appendSheetRow(
            targetSheetId,
            formatSheetRow(payloadWithMeta),
            'A1',
            targetCalendarId
        );
        await addBooking({
            ...payloadWithMeta,
            ...(calendarEventId ? { calendarEventId } : {}),
        });
    }
    async function updateBookingWithRemoteSync(
        updated: Booking,
        sheetsApi: {
            updateSheetRowById: (
                spreadsheetId: string,
                id: string,
                values: (string | number)[],
                sheetName?: string,
                calendarId?: string
            ) => Promise<void>;
            deleteSheetRowById: (
                spreadsheetId: string,
                id: string,
                options?: { sheetName?: string; calendarId?: string } | string
            ) => Promise<void>;
        }
    ): Promise<void> {
        const existing = bookings.value.find(
            (b) =>
                b.id === updated.id ||
                (b.bookingId === updated.bookingId && b.propertyId === updated.propertyId)
        );
        const oldYear = existing?.checkIn ? Number(existing.checkIn.slice(0, 4)) : null;
        const newYear = Number(updated.checkIn?.slice(0, 4)) || Number(getCurrentYear());
        const { targetSheetId, targetCalendarId } = resolvePropertySyncTargets(
            updated.propertyId,
            newYear
        );

        if (oldYear && oldYear !== newYear) {
            const oldSheetId = getPropertySpreadsheetId(updated.propertyId, oldYear);
            if (oldSheetId) {
                await sheetsApi
                    .deleteSheetRowById(oldSheetId, updated.bookingId, {
                        calendarId: undefined,
                    })
                    .catch((err) =>
                        console.warn('[Sync] Failed to clean up old year sheet row:', err)
                    );
            }
        }

        const nights = calculateNights(updated.checkIn, updated.checkOut);
        const resolvedStatus = updated.status || existing?.status || 'Booked';
        const doorCode =
            updated.doorCode ||
            existing?.doorCode ||
            sanitizeDoorCode(undefined, updated.bookingId, updated.checkIn, updated.listing);
        const updatedWithNights: Booking = {
            ...updated,
            nights,
            status: resolvedStatus,
            doorCode,
        };
        await sheetsApi.updateSheetRowById(
            targetSheetId,
            updatedWithNights.bookingId,
            formatSheetRow(updatedWithNights),
            '',
            targetCalendarId
        );
        await updateBooking(updatedWithNights);
    }
    async function deleteBookingWithRemoteSync(
        booking: Booking,
        sheetsApi: {
            deleteSheetRowById: (
                spreadsheetId: string,
                id: string,
                options?:
                    { sheetName?: string; calendarId?: string; calendarEventId?: string } | string
            ) => Promise<void>;
        }
    ): Promise<void> {
        const bookingYear = Number(booking.checkIn?.slice(0, 4)) || Number(getCurrentYear());
        const { targetSheetId, targetCalendarId } = resolvePropertySyncTargets(
            booking.propertyId,
            bookingYear,
            { requireCalendar: Boolean(booking.calendarEventId) }
        );
        await sheetsApi.deleteSheetRowById(targetSheetId, booking.bookingId, {
            calendarId: targetCalendarId,
            calendarEventId: booking.calendarEventId || undefined,
        });
        await deleteBooking(booking.id || booking.bookingId);
    }
    async function updateBookingStatusWithSync(
        booking: Booking,
        newStatus: BookingStatus,
        sheetsApi: Parameters<typeof updateBookingWithRemoteSync>[1]
    ): Promise<void> {
        const updatedBooking: Booking = {
            ...booking,
            status: newStatus,
        };

        await updateBookingWithRemoteSync(updatedBooking, sheetsApi);
    }
    async function markBookingComplete(
        booking: Booking,
        sheetsApi: Parameters<typeof updateBookingWithRemoteSync>[1]
    ): Promise<void> {
        await updateBookingStatusWithSync(booking, 'Completed', sheetsApi);
    }

    async function importBookingsFromGoogleSheets(
        propertyId: PropertyId,
        rows: (string | number)[][],
        targetYear?: number,
        skipReload = false
    ): Promise<SyncResult> {
        let importedCount = 0;
        let updatedCount = 0;
        let deletedCount = 0;
        const logs: SyncLogEntry[] = [];
        const processedBookingIds = new Set<string>();

        let minCheckIn = '9999-12-31';

        const localDbBookings = await db.bookings.where('propertyId').equals(propertyId).toArray();
        const existingMap = new Map<string, Booking>();
        localDbBookings.forEach((b) => existingMap.set(b.bookingId, b));

        const recordsToPut: Booking[] = [];

        for (const row of rows) {
            const rawBookingId = normalizeBookingId(row[0]);
            const rawListing = String(row[1] || '').trim();
            const rawGuestName = String(row[2] || '').trim();
            const checkIn = String(row[3] || '').trim();
            const checkOut = String(row[4] || '').trim();

            if (!checkIn || !checkOut || checkIn.length < 10 || checkOut.length < 10) continue;

            if (checkIn < minCheckIn) minCheckIn = checkIn;

            const isUnavailable =
                rawListing === 'Unavailable' || String(row[8] || '').trim() === 'Unavailable';

            const listing: BookingChannel = VALID_LISTINGS.has(rawListing as BookingChannel)
                ? (rawListing as BookingChannel)
                : isUnavailable
                  ? 'Unavailable'
                  : 'Whatsapp';

            const bookingId =
                rawBookingId ||
                (isUnavailable
                    ? `UNAVAILABLE-${checkIn}_${checkOut}`
                    : `DIRECT-${checkIn}_${checkOut}`);

            processedBookingIds.add(bookingId);

            const guestName = rawGuestName || (isUnavailable ? 'Unavailable' : 'Guest');
            const nights = calculateNights(checkIn, checkOut);
            const rawPayout = String(row[6] ?? '').replace(/[^0-9]/g, '');
            const payout = isUnavailable ? 0 : Number(rawPayout) || 0;
            const ownerPayout = isUnavailable ? 0 : calculateOwnerPayout(payout, propertyId);
            const rawStatus = String(row[8] || '')
                .trim()
                .toLowerCase();
            const status: BookingStatus = isUnavailable
                ? 'Unavailable'
                : STATUS_MAP[rawStatus] || 'Booked';
            const notes = String(row[9] || '').trim();
            const calendarEventId = String(row[10] || '').trim();
            const rawDoorCode = row[11];
            const doorCode = sanitizeDoorCode(rawDoorCode, bookingId, checkIn, listing);

            const existing = existingMap.get(bookingId);
            const payload: Booking = {
                id: existing?.id || `${propertyId}-${bookingId}`,
                propertyId,
                bookingId,
                listing,
                guestName,
                checkIn,
                checkOut,
                nights,
                payout,
                ownerPayout,
                status,
                notes: notes || undefined,
                calendarEventId: calendarEventId || undefined,
                doorCode,
                createdAt: existing?.createdAt || new Date().toISOString(),
            };

            if (!existing) {
                importedCount++;
                recordsToPut.push(payload);
                logs.push({
                    type: 'imported',
                    bookingId,
                    guestName,
                    propertyId,
                });
            } else {
                const diffs: BookingChangeDiff[] = [];

                if (payload.guestName !== existing.guestName) {
                    diffs.push({
                        field: 'guestName',
                        oldValue: existing.guestName,
                        newValue: payload.guestName,
                    });
                }
                if (payload.checkIn !== existing.checkIn) {
                    diffs.push({
                        field: 'checkIn',
                        oldValue: existing.checkIn,
                        newValue: payload.checkIn,
                    });
                }
                if (payload.checkOut !== existing.checkOut) {
                    diffs.push({
                        field: 'checkOut',
                        oldValue: existing.checkOut,
                        newValue: payload.checkOut,
                    });
                }
                if (payload.listing !== existing.listing) {
                    diffs.push({
                        field: 'listing',
                        oldValue: existing.listing,
                        newValue: payload.listing,
                    });
                }
                if (Number(payload.payout) !== Number(existing.payout)) {
                    diffs.push({
                        field: 'payout',
                        oldValue: existing.payout,
                        newValue: payload.payout,
                    });
                }
                if (Number(payload.nights) !== Number(existing.nights)) {
                    diffs.push({
                        field: 'nights',
                        oldValue: existing.nights,
                        newValue: payload.nights,
                    });
                }
                if (payload.status !== existing.status) {
                    diffs.push({
                        field: 'status',
                        oldValue: existing.status,
                        newValue: payload.status,
                    });
                }
                if ((payload.notes || '') !== (existing.notes || '')) {
                    diffs.push({
                        field: 'notes',
                        oldValue: existing.notes || '',
                        newValue: payload.notes || '',
                    });
                }

                if (diffs.length > 0) {
                    updatedCount++;
                    recordsToPut.push(payload);
                    logs.push({
                        type: 'updated',
                        bookingId,
                        guestName: payload.guestName,
                        propertyId,
                        diffs,
                    });
                } else if (
                    payload.ownerPayout !== existing.ownerPayout ||
                    (payload.calendarEventId || '') !== (existing.calendarEventId || '') ||
                    (payload.doorCode || '') !== (existing.doorCode || '')
                ) {
                    recordsToPut.push(payload);
                }
            }
        }

        if (recordsToPut.length > 0) {
            await db.bookings.bulkPut(recordsToPut);
        }

        if (processedBookingIds.size > 0) {
            const activeYear = targetYear
                ? String(targetYear)
                : minCheckIn !== '9999-12-31'
                  ? minCheckIn.slice(0, 4)
                  : getCurrentYear();

            // Only purge deleted bookings from the active operational year so historical years remain preserved
            const staleBookings = localDbBookings.filter(
                (b) => b.checkIn.startsWith(activeYear) && !processedBookingIds.has(b.bookingId)
            );
            if (staleBookings.length > 0) {
                const staleIds = staleBookings.map((b) => b.id);
                await db.bookings.bulkDelete(staleIds);
                deletedCount = staleIds.length;

                staleBookings.forEach((b) => {
                    logs.push({
                        type: 'deleted',
                        bookingId: b.bookingId,
                        guestName: b.guestName,
                        propertyId,
                    });
                });
            }
        }

        if (!skipReload && (recordsToPut.length > 0 || deletedCount > 0)) {
            await loadBookings();
        }

        return { importedCount, updatedCount, deletedCount, logs };
    }

    return {
        bookings,
        loadBookings,
        hasDateConflict,
        addBooking,
        updateBooking,
        deleteBooking,
        clearAllLocalBookings,
        addBookingWithRemoteSync,
        updateBookingWithRemoteSync,
        updateBookingStatusWithSync,
        markBookingComplete,
        deleteBookingWithRemoteSync,
        importBookingsFromGoogleSheets,
    };
});
