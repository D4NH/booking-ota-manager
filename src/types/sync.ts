import type { PropertyId } from '@/types/property';

export interface BookingChangeDiff {
    field: string;
    oldValue: unknown;
    newValue: unknown;
}

export interface SyncLogEntry {
    type: 'info' | 'imported' | 'updated' | 'deleted' | 'finance' | 'error';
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
    idleStreak?: number;
    errorMessage?: string;
    logs: SyncLogEntry[];
}

export interface SyncOptions {
    force?: boolean;
    silent?: boolean;
    scope?: 'all' | 'bookings' | 'finance';
    propertyId?: PropertyId | 'all';
}

export type SyncScope = 'all' | 'bookings' | 'finance';

export interface ManualSyncEventInput {
    scope: SyncScope;
    trigger?: 'auto' | 'manual';
    success: boolean;
    durationMs?: number;
    importedCount?: number;
    updatedCount?: number;
    deletedCount?: number;
    idleStreak?: number;
    errorMessage?: string;
    logs: SyncLogEntry[];
}

export interface SyncAllDataResult {
    success: boolean;
    totalImported: number;
    totalUpdated: number;
    totalDeleted: number;
    logs: SyncLogEntry[];
}
