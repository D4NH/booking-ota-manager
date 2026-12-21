import type { PropertyId } from '@/types/property';

export interface BookingChangeDiff {
    field: string;
    oldValue: unknown;
    newValue: unknown;
}

export interface SyncLogEntry {
    type: 'imported' | 'updated' | 'deleted' | 'finance' | 'error' | 'info';
    bookingId: string;
    guestName: string;
    propertyId: PropertyId | string;
    diffs?: BookingChangeDiff[];
}

export interface SyncResult {
    importedCount: number;
    updatedCount: number;
    deletedCount: number;
    logs: SyncLogEntry[];
}

export interface SyncRunRecord {
    id: string;
    timestamp: string;
    scope: 'all' | 'bookings' | 'finance';
    trigger: 'auto' | 'manual';
    success: boolean;
    durationMs: number;
    importedCount: number;
    updatedCount: number;
    deletedCount: number;
    errorMessage?: string;
    logs: SyncLogEntry[];
}
