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

export interface DeleteSheetRowOptions {
    sheetName?: string;
    calendarId?: string;
    calendarEventId?: string;
}

export interface SheetPropertiesResponse {
    sheets?: Array<{
        properties?: {
            sheetId?: number;
            title?: string;
            index?: number;
        };
    }>;
}

export interface GoogleTokenResponse {
    access_token: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
}

export interface GoogleTokenError {
    type?: 'unknown' | 'popup_closed' | 'popup_failed_to_open';
    message?: string;
}

export interface GoogleTokenClient {
    requestAccessToken: (options?: {
        prompt?: '' | 'none' | 'consent' | 'select_account';
        login_hint?: string;
    }) => void;
}
