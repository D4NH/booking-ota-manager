import type { Component } from 'vue';
import {
    Ban,
    CalendarCheck,
    CircleCheck,
    CircleX,
    Clock,
    HouseArrowLeft,
    RotateCwFadingClock,
    TriangleAlert,
} from '@lucide/vue';
import type { BookingStatus } from '@/types/booking';

export interface StatusMeta {
    icon: Component;
    iconClass: string;
    badgeClass: string;
}

export const BOOKING_STATUS: BookingStatus[] = [
    'Booked',
    'Checked-in',
    'Checking-out',
    'Waiting for payment',
    'Waiting for payout',
    'Completed',
    'No show',
    'Unavailable',
];

export const STATUS_STYLES: Record<BookingStatus, string> = {
    Booked: 'bg-mist-800/80 text-mist-300',
    'Waiting for payment': 'bg-orange-500/15 text-orange-300',
    'Checked-in': 'bg-lime-500/15 text-lime-300',
    'Checking-out': 'bg-yellow-500/15 text-yellow-300',
    'Waiting for payout': 'bg-sky-500/15 text-sky-300',
    Completed: 'bg-green-500/20 text-green-300',
    Unavailable: 'bg-rose-500/15 text-rose-300',
    'No show': 'bg-red-500/15 text-red-300',
};

const STATUS_ICON_META: Record<BookingStatus, { icon: Component; iconClass: string }> = {
    Booked: { icon: CalendarCheck, iconClass: 'text-mist-400' },
    'Checked-in': { icon: HouseArrowLeft, iconClass: 'text-lime-400' },
    'Checking-out': { icon: Clock, iconClass: 'text-yellow-400' },
    'Waiting for payment': { icon: TriangleAlert, iconClass: 'text-orange-400' },
    'Waiting for payout': { icon: RotateCwFadingClock, iconClass: 'text-sky-400' },
    Completed: { icon: CircleCheck, iconClass: 'text-green-400' },
    'No show': { icon: CircleX, iconClass: 'text-red-400' },
    Unavailable: { icon: Ban, iconClass: 'text-rose-400' },
};

const DEFAULT_CALENDAR_STYLE = {
    base: 'border-mist-700 bg-mist-800 hover:bg-mist-700',
    hover: 'border-mist-700 bg-mist-700',
};

export const CALENDAR_EVENT_STYLES: Record<string, { base: string; hover: string }> = {
    Booked: DEFAULT_CALENDAR_STYLE,
    Completed: {
        base: 'opacity-60 border-mist-800 hover:bg-mist-700',
        hover: 'opacity-60 border-mist-700 bg-mist-700',
    },
    'Waiting for payment': {
        base: 'border-amber-500/30 bg-amber-500/15 hover:bg-amber-500/40',
        hover: 'border-amber-500/30 bg-amber-500/40',
    },
    'Waiting for payout': {
        base: 'border-sky-500/30 bg-sky-500/15 hover:bg-sky-500/40',
        hover: 'border-sky-500/30 bg-sky-500/40',
    },
    'Checked-in': {
        base: 'border-lime-500/30 bg-lime-500/15 hover:bg-lime-500/40',
        hover: 'border-lime-500/30 bg-lime-500/40',
    },
    'No show': {
        base: 'border-red-500/40 bg-red-500/10 hover:bg-red-500/40',
        hover: 'border-red-500/40 bg-red-500/40',
    },
    Unavailable: {
        base: 'border-red-500/20 bg-red-500/10 hover:bg-red-500/40',
        hover: 'border-red-500/40 bg-red-500/40',
    },
};

export const STATUS_BASE_CLASS =
    'inline-flex items-center justify-center rounded-sm border-mist-900 border-b-2 px-1.5 pt-1 pb-1.5 text-[11px] font-medium leading-none text-nowrap capitalize translate-y-[1px]';

export function getStatusMeta(status: string): StatusMeta {
    const key = status as BookingStatus;
    const iconMeta = STATUS_ICON_META[key] ?? STATUS_ICON_META.Booked;
    const badgeClass = STATUS_STYLES[key] ?? STATUS_STYLES.Booked;

    return {
        icon: iconMeta.icon,
        iconClass: iconMeta.iconClass,
        badgeClass,
    };
}

export function getStatusStyle(status: string, isCalendar = false, isHovered = false): string {
    const calendarStyle = CALENDAR_EVENT_STYLES[status] ?? DEFAULT_CALENDAR_STYLE;
    const statusColors = STATUS_STYLES[status as BookingStatus] ?? STATUS_STYLES.Booked;

    if (!isCalendar) {
        return `${STATUS_BASE_CLASS} ${statusColors}`;
    }

    return isHovered ? calendarStyle.hover : calendarStyle.base;
}
