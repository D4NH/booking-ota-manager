<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import {
    Bed,
    Calendar,
    Coins,
    Hash,
    House,
    Link,
    MapPinHouse,
    Plus,
    RulerDimensionLine,
    ShowerHead,
    Trash,
    X,
} from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Property, PropertyId, PropertySpreadsheet } from '@/types/property';
import AppButton from '@/components/ui/AppButton.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    propertyToEdit?: Property | null;
}

interface SpreadsheetFormRow {
    year: number | '';
    spreadsheetId: string;
    active: boolean;
}

interface PropertyFormState extends Omit<
    Property,
    | 'coordinates'
    | 'wifi'
    | 'price'
    | 'bedrooms'
    | 'bathrooms'
    | 'plotSize'
    | 'spreadsheets'
    | 'spreadsheetIds'
> {
    coordinates: {
        lat: number | '';
        lng: number | '';
    };
    price: number | '';
    bedrooms: number | '';
    bathrooms: number | '';
    plotSize: number | '';
    wifi: {
        ssid: string;
        pwd: string;
    };
    calendarId: string;
    calendarUrl: string;
    spreadsheets: SpreadsheetFormRow[];
}

const { propertyToEdit = null } = defineProps<Props>();
const emit = defineEmits<{
    close: [];
    save: [payload: Property];
}>();

const propertyStore = usePropertyStore();

useEscapeKey(closeModal);

const form = ref<PropertyFormState>(createFormData(propertyToEdit));

const isEditing = computed<boolean>(() => Boolean(propertyToEdit?.id));

watch(
    () => propertyToEdit,
    (newVal) => {
        form.value = createFormData(newVal);
    },
    { immediate: true }
);

function buildSpreadsheetRows(source?: Partial<Property> | null): SpreadsheetFormRow[] {
    if (source?.spreadsheets?.length) {
        return source.spreadsheets.map((s) => ({
            year: s.year,
            spreadsheetId: s.spreadsheetId,
            active: s.active,
        }));
    }
    if (source?.spreadsheetIds) {
        return Object.entries(source.spreadsheetIds)
            .filter(([, id]) => Boolean(id))
            .map(([year, spreadsheetId]) => ({
                year: Number(year),
                spreadsheetId: String(spreadsheetId),
                active: true,
            }));
    }
    return [];
}
function createFormData(source?: Partial<Property> | null): PropertyFormState {
    return {
        id: source?.id ?? ('' as PropertyId),
        name: source?.name ?? '',
        address: source?.address ?? '',
        coordinates: {
            lat: source?.coordinates?.lat ?? '',
            lng: source?.coordinates?.lng ?? '',
        },
        color: source?.color || '#a3e635',
        price: source?.price ?? '',
        codePrefix: source?.codePrefix ?? '',
        bedrooms: source?.bedrooms ?? '',
        bathrooms: source?.bathrooms ?? '',
        plotSize: source?.plotSize ?? '',
        wifi: {
            ssid: source?.wifi?.ssid ?? '',
            pwd: source?.wifi?.pwd ?? '',
        },
        available: source?.available ?? false,
        calendarId: source?.calendarId ?? '',
        calendarUrl: source?.calendarUrl ?? '',
        spreadsheets: buildSpreadsheetRows(source),
    };
}
function addSpreadsheetRow(): void {
    const existingYears = form.value.spreadsheets
        .map((s) => Number(s.year))
        .filter((y) => !Number.isNaN(y) && y > 0);
    const nextYear = existingYears.length
        ? Math.max(...existingYears) + 1
        : new Date().getFullYear();

    form.value.spreadsheets.push({
        year: nextYear,
        spreadsheetId: '',
        active: true,
    });
}
function removeSpreadsheetRow(index: number): void {
    form.value.spreadsheets.splice(index, 1);
}
function closeModal(): void {
    emit('close');
}
async function handleDeleteProperty(): Promise<void> {
    if (!propertyToEdit?.id) return;
    if (window.confirm(`Delete property ${propertyToEdit.name}?`)) {
        await propertyStore.deleteProperty(propertyToEdit.id);
        closeModal();
    }
}
function handleSubmit(): void {
    if (!form.value.name || !form.value.codePrefix) return;

    const generatedId = (form.value.id ||
        form.value.name
            .toLowerCase()
            .split('-')[1]
            ?.replace(/[^a-z0-9]/g, '') ||
        form.value.name.toLowerCase().replace(/[^a-z0-9]/g, '')) as PropertyId;

    const latVal = form.value.coordinates.lat;
    const lngVal = form.value.coordinates.lng;

    const hasCoordinates =
        latVal !== '' &&
        lngVal !== '' &&
        !Number.isNaN(Number(latVal)) &&
        !Number.isNaN(Number(lngVal));

    const coordinates = hasCoordinates
        ? {
              lat: Number(latVal),
              lng: Number(lngVal),
          }
        : undefined;

    const wifiSsid = form.value.wifi.ssid.trim();
    const wifiPwd = form.value.wifi.pwd.trim();

    const spreadsheets: PropertySpreadsheet[] = form.value.spreadsheets
        .filter((s) => Number(s.year) > 0 && s.spreadsheetId.trim())
        .map((s) => ({
            year: Number(s.year),
            spreadsheetId: s.spreadsheetId.trim(),
            active: s.active,
        }))
        .sort((a, b) => a.year - b.year);

    const spreadsheetIds: Record<number, string> = {};
    for (let i = 0; i < spreadsheets.length; i++) {
        const entry = spreadsheets[i];
        if (entry) {
            spreadsheetIds[entry.year] = entry.spreadsheetId;
        }
    }

    const payload: Property = {
        id: generatedId,
        name: form.value.name.trim(),
        address: form.value.address.trim(),
        color: form.value.color,
        codePrefix: form.value.codePrefix.trim(),
        price: Number(form.value.price) || 0,
        bedrooms: Number(form.value.bedrooms) || 0,
        bathrooms: Number(form.value.bathrooms) || 0,
        plotSize: Number(form.value.plotSize) || 0,
        coordinates,
        wifi: wifiSsid || wifiPwd ? { ssid: wifiSsid, pwd: wifiPwd } : undefined,
        available: form.value.available,
        calendarId: form.value.calendarId.trim() || undefined,
        calendarUrl: form.value.calendarUrl.trim() || undefined,
        spreadsheets,
        spreadsheetIds,
    };

    emit('save', payload);
    closeModal();
}
</script>

<template>
    <Teleport to="body">
        <div
            class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-mist-950/75 p-4 backdrop-blur-sm">
            <div
                class="w-full max-w-2xl animate-in space-y-4 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-md duration-150 zoom-in-95 fade-in">
                <div
                    class="-mt-4 -mr-4 -ml-4 flex items-center justify-between rounded-t-md border-b border-mist-800 bg-mist-950/60 p-4">
                    <div>
                        <h2 class="text-base font-semibold">
                            {{ isEditing ? 'Edit Property' : 'Add New Property' }}
                        </h2>
                        <p
                            v-if="isEditing"
                            class="text-xs text-mist-400">
                            ID: {{ form.id }}
                        </p>
                        <p
                            v-else
                            class="text-xs text-mist-400">
                            Manage listing details, pricing, and access
                        </p>
                    </div>
                    <AppButton
                        variant="icon"
                        @click="closeModal">
                        <template #icon>
                            <X />
                        </template>
                    </AppButton>
                </div>

                <form
                    class="max-h-[80vh] space-y-4 overflow-y-auto pr-1"
                    @submit.prevent="handleSubmit">
                    <div class="grid grid-cols-1 items-end gap-3 sm:grid-cols-9">
                        <div class="w-full sm:col-span-8">
                            <TextInput
                                id="name"
                                v-model="form.name"
                                input-label="Property Name"
                                type="text"
                                placeholder="Mai House Jogja - Area"
                                required>
                                <template #icon>
                                    <House />
                                </template>
                            </TextInput>
                        </div>
                        <div class="flex items-center gap-2 sm:block sm:text-center">
                            <label class="block cursor-pointer text-xs font-semibold text-mist-400">
                                Available
                            </label>
                            <input
                                v-model="form.available"
                                class="accent-lime-500 sm:mt-1"
                                type="checkbox" />
                        </div>
                    </div>

                    <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <TextInput
                            id="prefix"
                            v-model.trim="form.codePrefix"
                            input-label="Prefix"
                            type="text"
                            placeholder="MHJ"
                            required>
                            <template #icon>
                                <Hash />
                            </template>
                        </TextInput>
                        <div class="w-full">
                            <label
                                for="color"
                                class="mb-1 block text-xs font-medium text-mist-400">
                                Color
                            </label>
                            <div class="relative flex items-center gap-0.5">
                                <input
                                    v-model="form.color"
                                    type="color"
                                    class="h-8.5 w-12 cursor-pointer rounded-md border border-mist-800 bg-mist-950/50 px-1 py-1" />
                                <input
                                    id="color"
                                    v-model="form.color"
                                    name="color"
                                    class="block w-full rounded-md border border-mist-800 bg-mist-950/50 px-3 py-1 font-mono text-mist-200 transition-colors focus:border-lime-500 focus:outline-none sm:text-sm sm:leading-6" />
                            </div>
                        </div>
                        <TextInput
                            id="price"
                            v-model.number.trim="form.price"
                            input-label="Base Price (IDR)"
                            type="number"
                            min="1"
                            placeholder="1.000.000"
                            required>
                            <template #icon>
                                <Coins />
                            </template>
                        </TextInput>
                    </div>

                    <TextInput
                        id="address"
                        v-model="form.address"
                        input-label="Address"
                        type="text"
                        placeholder="Street, subdistrict, city"
                        required>
                        <template #icon>
                            <MapPinHouse />
                        </template>
                    </TextInput>

                    <div class="space-y-2 rounded-md border border-mist-800 bg-mist-950/40 p-3">
                        <span
                            class="block text-[11px] font-semibold tracking-wider text-mist-400 uppercase">
                            Calendar &amp; Booking Sync
                        </span>
                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <TextInput
                                id="calendar-id"
                                v-model.trim="form.calendarId"
                                input-label="Google Calendar ID"
                                type="text"
                                placeholder="xxxx@group.calendar.google.com">
                                <template #icon>
                                    <Calendar />
                                </template>
                            </TextInput>
                            <TextInput
                                id="calendar-url"
                                v-model.trim="form.calendarUrl"
                                input-label="iCal / Proxy URL"
                                type="url"
                                placeholder="https://mhj-calendar-proxy.../piyungan.ics">
                                <template #icon>
                                    <Link />
                                </template>
                            </TextInput>
                        </div>

                        <div class="pt-1">
                            <div class="mb-2 flex items-center justify-between">
                                <span class="text-xs font-medium text-mist-400">
                                    Booking Spreadsheets
                                </span>
                                <button
                                    type="button"
                                    class="inline-flex cursor-pointer items-center gap-1 rounded border border-mist-700 bg-mist-900 px-2 py-1 text-[11px] font-medium text-lime-400 transition hover:bg-mist-800"
                                    @click="addSpreadsheetRow">
                                    <Plus :size="12" />
                                    Add Year
                                </button>
                            </div>

                            <div
                                v-if="form.spreadsheets.length === 0"
                                class="rounded border border-dashed border-mist-800 p-2 text-center text-[11px] text-mist-500">
                                No booking spreadsheets configured.
                            </div>

                            <div
                                v-else
                                class="space-y-2">
                                <div
                                    v-for="(sheet, idx) in form.spreadsheets"
                                    :key="idx"
                                    class="grid grid-cols-12 items-center gap-2">
                                    <input
                                        v-model.number="sheet.year"
                                        type="number"
                                        min="2020"
                                        max="2100"
                                        placeholder="2026"
                                        class="col-span-2 rounded-md border border-mist-800 bg-mist-950/50 px-2.5 py-1.5 font-mono text-xs text-mist-200 focus:border-lime-500 focus:outline-none" />
                                    <input
                                        v-model.trim="sheet.spreadsheetId"
                                        type="text"
                                        placeholder="Spreadsheet ID"
                                        class="col-span-7 rounded-md border border-mist-800 bg-mist-950/50 px-2.5 py-1.5 font-mono text-xs text-mist-200 focus:border-lime-500 focus:outline-none" />
                                    <label
                                        class="col-span-2 flex cursor-pointer items-center justify-center gap-1 text-[11px] text-mist-300">
                                        <input
                                            v-model="sheet.active"
                                            type="checkbox"
                                            class="accent-lime-500" />
                                        Active
                                    </label>
                                    <div class="col-span-1 flex justify-end">
                                        <AppButton
                                            variant="icon"
                                            color="rose"
                                            @click="removeSpreadsheetRow(idx)">
                                            <template #icon>
                                                <Trash />
                                            </template>
                                        </AppButton>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="space-y-2 rounded-md border border-mist-800 bg-mist-950/40 p-3">
                        <span
                            class="block text-[11px] font-semibold tracking-wider text-mist-400 uppercase">
                            GPS Coordinates
                        </span>
                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <TextInput
                                id="lat"
                                v-model.number="form.coordinates.lat"
                                input-label="Latitude"
                                type="number"
                                step="any"
                                placeholder="-7.8512" />
                            <TextInput
                                id="long"
                                v-model.number="form.coordinates.lng"
                                input-label="Longitude"
                                type="number"
                                step="any"
                                placeholder="110.395" />
                        </div>
                    </div>

                    <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <TextInput
                            id="bedrooms"
                            v-model.number.trim="form.bedrooms"
                            input-label="Bedrooms"
                            type="number"
                            placeholder="1"
                            min="1"
                            required>
                            <template #icon>
                                <Bed />
                            </template>
                        </TextInput>
                        <TextInput
                            id="bathrooms"
                            v-model.number.trim="form.bathrooms"
                            input-label="Bathrooms"
                            type="number"
                            placeholder="1"
                            min="1"
                            required>
                            <template #icon>
                                <ShowerHead :size="16" />
                            </template>
                        </TextInput>
                        <TextInput
                            id="size"
                            v-model.number.trim="form.plotSize"
                            input-label="Plot Size m²"
                            type="number"
                            placeholder="100"
                            min="1"
                            required>
                            <template #icon>
                                <RulerDimensionLine />
                            </template>
                        </TextInput>
                    </div>

                    <div class="space-y-2 rounded-md border border-mist-800 bg-mist-950/40 p-3">
                        <span
                            class="block text-[11px] font-semibold tracking-wider text-mist-400 uppercase">
                            Guest Wi-Fi Details
                        </span>
                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <TextInput
                                id="wifi-ssid"
                                v-model="form.wifi.ssid"
                                input-label="Network (SSID)"
                                type="text"
                                placeholder="SSID" />
                            <TextInput
                                id="wifi-pwd"
                                v-model="form.wifi.pwd"
                                input-label="Password"
                                type="text"
                                placeholder="P4SsW0rD!" />
                        </div>
                    </div>

                    <div
                        class="flex items-center gap-3"
                        :class="[isEditing ? 'justify-between' : 'justify-end']">
                        <AppButton
                            v-if="isEditing"
                            label="Delete Property"
                            variant="text"
                            color="rose"
                            class="-ml-2"
                            @click="handleDeleteProperty">
                            <template #icon>
                                <Trash />
                            </template>
                        </AppButton>
                        <div class="flex items-center gap-4">
                            <AppButton
                                label="Cancel"
                                variant="text"
                                @click="closeModal" />
                            <AppButton
                                type="submit"
                                :label="isEditing ? 'Save Changes' : 'Create Property'" />
                        </div>
                    </div>
                </form>
            </div>
        </div>
    </Teleport>
</template>
