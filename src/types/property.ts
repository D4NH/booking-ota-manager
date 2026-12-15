export type PropertyId = 'piyungan' | 'wonosari' | 'banguntapan' | 'nusadua';

export interface PropertySpreadsheet {
    year: number;
    spreadsheetId: string;
    active: boolean;
}

export interface Property {
    id: PropertyId;
    name: string;
    address: string;
    coordinates?: {
        lat: number;
        lng: number;
    };
    price: number;
    codePrefix: string;
    color: string;
    bedrooms: number;
    bathrooms: number;
    plotSize: number;
    wifi?: {
        ssid: string;
        pwd: string;
    };
    available: boolean;
    calendarId?: string;
    calendarUrl?: string;
    spreadsheetIds?: Record<number, string>;
    spreadsheets?: PropertySpreadsheet[];
}

export type LiveStatus = 'Occupied' | 'Vacant';

export interface ListingBreakdown {
    listing: string;
    count: number;
    payout: number;
}

export interface PropertyPerformance {
    id: PropertyId;
    name: string;
    monthlyRevenue: number;
    totalBookingsCount: number;
    occupancyRate: number;
    liveStatus: LiveStatus;
    currentGuestName?: string;
    listings: ListingBreakdown[];
}

export interface PortfolioSummary {
    totalPropertiesCount: number;
    totalActiveListings: number;
    totalMonthlyPayout: number;
}

export type MonthlyPropertyRevenue = {
    label: string;
} & Record<PropertyId, number>;

export interface PropertyForm {
    id: PropertyId | '';
    name: string;
    address: string;
    color: string;
    price: number | '';
    codePrefix: string;
}
