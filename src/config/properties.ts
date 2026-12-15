import { reactive } from 'vue';
import type { Property, PropertyId } from '@/types/property';

export interface PropertyConfig extends Property {
    defaultRange: string;
    spreadsheetId?: string;
}

export const PROPERTY_CONFIGS = reactive<Record<string, PropertyConfig>>({}) as Record<
    PropertyId,
    PropertyConfig
>;
export const PROPERTY_LIST = reactive<Property[]>([]);

export function syncPropertyConfigCache(properties: Property[]): void {
    const nextIds = new Set<string>();

    for (let i = 0; i < properties.length; i++) {
        const prop = properties[i];
        if (!prop?.id) continue;

        nextIds.add(prop.id);

        const spreadsheetIds: Record<number, string> = { ...prop.spreadsheetIds };
        if (prop.spreadsheets?.length) {
            for (let j = 0; j < prop.spreadsheets.length; j++) {
                const entry = prop.spreadsheets[j];
                if (entry && entry.year && entry.spreadsheetId) {
                    spreadsheetIds[entry.year] = entry.spreadsheetId;
                }
            }
        }

        const currentYear = new Date().getFullYear();
        const fallbackSheetId =
            spreadsheetIds[currentYear] ||
            Object.values(spreadsheetIds).find((id) => Boolean(id.trim()));

        (PROPERTY_CONFIGS as Record<string, PropertyConfig>)[prop.id] = {
            ...prop,
            defaultRange: 'A2:L',
            spreadsheetIds,
            spreadsheetId: fallbackSheetId,
        };
    }

    for (const existingKey of Object.keys(PROPERTY_CONFIGS)) {
        if (!nextIds.has(existingKey)) {
            delete (PROPERTY_CONFIGS as Record<string, PropertyConfig>)[existingKey];
        }
    }

    PROPERTY_LIST.splice(0, PROPERTY_LIST.length, ...properties);
}
export function getPropertyConfig(propertyId: PropertyId | string): PropertyConfig | undefined {
    return (PROPERTY_CONFIGS as Record<string, PropertyConfig>)[propertyId];
}
export function getPropertySpreadsheetId(
    propertyId: PropertyId | string,
    year?: number | string
): string {
    const config = getPropertyConfig(propertyId);
    if (!config) return '';

    const targetYear = Number(year) || new Date().getFullYear();
    const sheetIdForYear = config.spreadsheetIds?.[targetYear];

    return sheetIdForYear || config.spreadsheetId || '';
}
export function shouldSyncCalendarForYear(year: number | string | undefined): boolean {
    const currentYear = new Date().getFullYear();
    const targetYear = Number(year) || currentYear;

    return targetYear >= currentYear;
}
export const PROPERTY_THEMES: Record<PropertyId, string> = {
    wonosari: 'text-sky-300 bg-sky-500/15',
    piyungan: 'text-emerald-300 bg-emerald-500/15 ',
    banguntapan: 'text-amber-300 bg-amber-500/15 ',
    nusadua: 'text-fuchsia-300 bg-fuchsia-500/15',
};
export const PROPERTY_DOT_COLORS: Record<PropertyId, string> = {
    wonosari: 'bg-sky-400',
    piyungan: 'bg-emerald-500',
    banguntapan: 'bg-amber-400',
    nusadua: 'bg-fuchsia-400',
};
export const PROPERTY_BASE_CLASS =
    'inline-flex items-center justify-center rounded-sm border-b-2 border-mist-900/50 px-1.5 pt-1 pb-1.5 text-[11px] font-medium leading-none text-nowrap capitalize translate-y-[1px]';
export const getPropertyStyle = (id: PropertyId | string, isDot?: boolean): string => {
    const statusColors = PROPERTY_THEMES[id as PropertyId] || PROPERTY_THEMES.piyungan;
    const dotColor = PROPERTY_DOT_COLORS[id as PropertyId] || PROPERTY_DOT_COLORS.piyungan;

    return isDot ? dotColor : `${PROPERTY_BASE_CLASS} ${statusColors}`;
};
