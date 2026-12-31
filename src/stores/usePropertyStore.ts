import { ref, computed, toRaw } from 'vue';
import { defineStore } from 'pinia';
import { db } from '@/db';
import { syncPropertyConfigCache } from '@/config/properties';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import type { Property, PropertyId, PropertySpreadsheet } from '@/types/property';
import { toast } from 'vue-toastflow';

const FINANCE_SPREADSHEET_ID = import.meta.env.VITE_FINANCE_SPREADSHEET_ID as string;
const PREFERRED_ORDER: readonly PropertyId[] = ['piyungan', 'wonosari', 'banguntapan', 'nusadua'];

const toastConfig = {
    loading: {
        title: 'Saving property...',
        description: 'Syncing with Google Sheets and local database.',
    },
    success: {
        title: 'Success!',
        description: 'Property saved successfully.',
    },
    error: {
        title: 'Error',
        description: 'Failed to save the property.',
    },
};

function sanitizePropertyRecord(property: Property): Property {
    return JSON.parse(JSON.stringify(toRaw(property))) as Property;
}
function parseCoordinates(raw: unknown): Property['coordinates'] {
    const str = String(raw || '').trim();
    if (!str) return undefined;

    const parts = str.split(',').map((part) => Number(part.trim()));
    if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        return { lat: parts[0]!, lng: parts[1]! };
    }
    return undefined;
}
function formatPropertyRow(property: Property): (string | number)[] {
    const coords = property.coordinates
        ? `${property.coordinates.lat}, ${property.coordinates.lng}`
        : '';

    return [
        property.id,
        property.name,
        property.address,
        property.calendarId || '',
        property.calendarUrl || '',
        property.color,
        property.codePrefix,
        property.price,
        property.bedrooms,
        property.bathrooms,
        property.plotSize,
        property.wifi?.ssid || '',
        property.wifi?.pwd || '',
        coords,
        property.available ? 'TRUE' : 'FALSE',
    ];
}
function sortPropertiesList(list: Property[]): Property[] {
    return [...list].sort((a, b) => {
        const indexA = PREFERRED_ORDER.indexOf(a.id);
        const indexB = PREFERRED_ORDER.indexOf(b.id);
        const rankA = indexA === -1 ? 999 : indexA;
        const rankB = indexB === -1 ? 999 : indexB;
        return rankA - rankB;
    });
}

export const usePropertyStore = defineStore('property', () => {
    const {
        batchFetchSheetRows,
        updateSheetRowById,
        appendSheetRow,
        deleteSheetRowById,
        fetchSheetRows,
        updateSheetRange,
    } = useGoogleSheets();

    const properties = ref<Property[]>([]);
    const sortedProperties = computed<Property[]>(() => sortPropertiesList(properties.value));

    function applyPropertiesState(list: Property[]): void {
        const sorted = sortPropertiesList(list);
        properties.value = sorted;
        syncPropertyConfigCache(sorted);
    }

    async function loadProperties(): Promise<void> {
        const cached = await db.properties.toArray();
        applyPropertiesState(cached);
    }

    async function syncPropertiesFromGoogleSheets(): Promise<void> {
        if (!FINANCE_SPREADSHEET_ID) return;

        const [propertyRows = [], spreadsheetRows = []] = await batchFetchSheetRows(
            FINANCE_SPREADSHEET_ID,
            ["'Properties'!A2:O", "'Property_Spreadsheets'!A2:D"]
        );

        if (!propertyRows.length) return;

        const sheetsByProperty = new Map<string, PropertySpreadsheet[]>();
        for (let i = 0; i < spreadsheetRows.length; i++) {
            const r = spreadsheetRows[i];
            if (!r) continue;
            const propertyId = String(r[0] || '').trim();
            const year = Number(r[1]);
            const spreadsheetId = String(r[2] || '').trim();
            const active =
                String(r[3] ?? '')
                    .trim()
                    .toUpperCase() === 'TRUE';

            if (!propertyId || !year || !spreadsheetId) continue;

            const bucket = sheetsByProperty.get(propertyId) ?? [];
            bucket.push({ year, spreadsheetId, active });
            sheetsByProperty.set(propertyId, bucket);
        }

        const existingById = new Map<string, Property>(properties.value.map((p) => [p.id, p]));

        const parsedProperties: Property[] = propertyRows
            .filter((r) => r[0] && String(r[0]).trim())
            .map((r): Property => {
                const id = String(r[0]).trim() as PropertyId;
                const existing = existingById.get(id);
                const wifiSsid = String(r[11] || '').trim();
                const wifiPwd = String(r[12] || '').trim();
                const rawPrice = String(r[7] ?? '').replace(/[^0-9.-]+/g, '');

                const spreadsheets = (
                    sheetsByProperty.get(id) ??
                    existing?.spreadsheets ??
                    []
                ).sort((a, b) => a.year - b.year);

                const spreadsheetIds: Record<number, string> = {};
                for (let i = 0; i < spreadsheets.length; i++) {
                    const entry = spreadsheets[i];
                    if (entry) {
                        spreadsheetIds[entry.year] = entry.spreadsheetId;
                    }
                }

                return {
                    id,
                    name: String(r[1] || '').trim(),
                    address: String(r[2] || '').trim(),
                    calendarId: String(r[3] || '').trim() || undefined,
                    calendarUrl: String(r[4] || '').trim() || undefined,
                    color: String(r[5] || '').trim() || '#a3e635',
                    codePrefix: String(r[6] || '').trim(),
                    price: Number(rawPrice) || 0,
                    bedrooms: Number(r[8]) || 0,
                    bathrooms: Number(r[9]) || 0,
                    plotSize: Number(r[10]) || 0,
                    wifi: wifiSsid || wifiPwd ? { ssid: wifiSsid, pwd: wifiPwd } : undefined,
                    coordinates: parseCoordinates(r[13]),
                    available:
                        String(r[14] ?? '')
                            .trim()
                            .toUpperCase() === 'TRUE',
                    spreadsheets,
                    spreadsheetIds,
                };
            });

        if (!parsedProperties.length) return;

        const cleanRecords = parsedProperties.map(sanitizePropertyRecord);
        applyPropertiesState(cleanRecords);

        await db.transaction('rw', db.properties, async () => {
            await db.properties.clear();
            await db.properties.bulkPut(cleanRecords);
        });
    }

    async function addProperty(property: Property): Promise<void> {
        const plainRecord = sanitizePropertyRecord(property);
        await db.properties.add(plainRecord);
        await loadProperties();
    }
    async function saveProperty(propertyData: Property): Promise<void> {
        await toast.loading(async () => {
            const cleanProperty = sanitizePropertyRecord(propertyData);
            const existing = properties.value.find((p) => p.id === cleanProperty.id);

            if (FINANCE_SPREADSHEET_ID) {
                await updateSheetRowById(
                    FINANCE_SPREADSHEET_ID,
                    cleanProperty.id,
                    formatPropertyRow(cleanProperty),
                    'Properties'
                );

                const existingByYear = new Map<number, PropertySpreadsheet>(
                    (existing?.spreadsheets || []).map((entry) => [entry.year, entry])
                );
                const validSpreadsheets = (cleanProperty.spreadsheets || []).filter(
                    (entry) => entry.year && entry.spreadsheetId.trim()
                );
                const newSpreadsheets = validSpreadsheets.filter(
                    (entry) => !existingByYear.has(entry.year)
                );
                const changedSpreadsheets = validSpreadsheets.filter((entry) => {
                    const prev = existingByYear.get(entry.year);
                    return (
                        prev &&
                        (prev.active !== entry.active ||
                            prev.spreadsheetId.trim() !== entry.spreadsheetId.trim())
                    );
                });

                for (let i = 0; i < newSpreadsheets.length; i++) {
                    const entry = newSpreadsheets[i];
                    if (!entry) continue;
                    await appendSheetRow(
                        FINANCE_SPREADSHEET_ID,
                        [
                            cleanProperty.id,
                            entry.year,
                            entry.spreadsheetId.trim(),
                            entry.active ? 'TRUE' : 'FALSE',
                        ],
                        "'Property_Spreadsheets'!A1"
                    );
                }

                if (changedSpreadsheets.length > 0) {
                    const sheetRows = await fetchSheetRows(
                        FINANCE_SPREADSHEET_ID,
                        "'Property_Spreadsheets'!A2:D"
                    );
                    for (let i = 0; i < changedSpreadsheets.length; i++) {
                        const entry = changedSpreadsheets[i];
                        if (!entry) continue;

                        const rowIndex = sheetRows.findIndex(
                            (r) =>
                                String(r[0] || '').trim() === cleanProperty.id &&
                                Number(r[1]) === entry.year
                        );
                        if (rowIndex === -1) continue;

                        const rowNumber = rowIndex + 2;
                        await updateSheetRange(
                            FINANCE_SPREADSHEET_ID,
                            `'Property_Spreadsheets'!A${rowNumber}:D${rowNumber}`,
                            [
                                [
                                    cleanProperty.id,
                                    entry.year,
                                    entry.spreadsheetId.trim(),
                                    entry.active ? 'TRUE' : 'FALSE',
                                ],
                            ]
                        );
                    }
                }
            }

            await db.properties.put(cleanProperty);
            await loadProperties();
        }, toastConfig);
    }
    async function deleteProperty(id: PropertyId): Promise<void> {
        if (FINANCE_SPREADSHEET_ID) {
            await deleteSheetRowById(FINANCE_SPREADSHEET_ID, id, 'Properties');
        }
        await db.properties.delete(id);
        await loadProperties();
    }

    async function clearAllProperties(): Promise<void> {
        await db.properties.clear();
        await loadProperties();
    }

    return {
        properties,
        sortedProperties,
        loadProperties,
        syncPropertiesFromGoogleSheets,
        addProperty,
        saveProperty,
        deleteProperty,
        clearAllProperties,
    };
});
