<script setup lang="ts">
import { ref, watch, computed } from 'vue';
import {
    Bed,
    Calendar,
    BanknoteCheck,
    House,
    Link,
    MapPinHouse,
    Plus,
    RulerDimensionLine,
    ShowerHead,
    Trash,
} from '@lucide/vue';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { Property, PropertyId, PropertySpreadsheet } from '@/types/property';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    propertyToEdit?: Property | null;
}

interface SpreadsheetFormRow {
    year: number | '';
    spreadsheetId: string;
    active: boolean;
}

interface PropertyFieldErrors {
    name: string;
    codePrefix: string;
    price: string;
    address: string;
    bedrooms: string;
    bathrooms: string;
    plotSize: string;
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
const isOpen = defineModel<boolean>({ default: false });

const propertyStore = usePropertyStore();

const activeProperty = ref<Property | null>(null);
const isDeleting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);
const form = ref<PropertyFormState>(createFormData(null));

const isEditing = computed<boolean>(() => Boolean(activeProperty.value?.id));
const modalSubtitle = computed<string>(() =>
    isEditing.value ? `ID: ${form.value.id}` : 'Manage listing details, pricing, and access'
);
const fieldErrors = computed<PropertyFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    return {
        name: show && !form.value.name.trim() ? 'Property name is required' : '',
        codePrefix: show && !form.value.codePrefix.trim() ? 'Prefix is required' : '',
        price: show && !(Number(form.value.price) > 0) ? 'Enter a base price' : '',
        address: show && !form.value.address.trim() ? 'Address is required' : '',
        bedrooms: show && !(Number(form.value.bedrooms) > 0) ? 'Required' : '',
        bathrooms: show && !(Number(form.value.bathrooms) > 0) ? 'Required' : '',
        plotSize: show && !(Number(form.value.plotSize) > 0) ? 'Required' : '',
    };
});
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));

watch(
    () => isOpen.value,
    (open) => {
        if (!open) return;
        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;
        activeProperty.value = propertyToEdit;
        form.value = createFormData(propertyToEdit);
    },
    { immediate: true, flush: 'sync' }
);

function serializePropertyForCompare(p: Property): string {
    return JSON.stringify({
        id: p.id,
        name: p.name.trim(),
        address: p.address.trim(),
        color: p.color,
        codePrefix: p.codePrefix.trim(),
        price: Number(p.price) || 0,
        bedrooms: Number(p.bedrooms) || 0,
        bathrooms: Number(p.bathrooms) || 0,
        plotSize: Number(p.plotSize) || 0,
        lat: p.coordinates?.lat ?? null,
        lng: p.coordinates?.lng ?? null,
        wifiSsid: p.wifi?.ssid?.trim() || '',
        wifiPwd: p.wifi?.pwd?.trim() || '',
        available: Boolean(p.available),
        calendarId: p.calendarId?.trim() || '',
        calendarUrl: p.calendarUrl?.trim() || '',
        spreadsheets: (p.spreadsheets || [])
            .map((s) => ({
                year: Number(s.year),
                spreadsheetId: s.spreadsheetId.trim(),
                active: Boolean(s.active),
            }))
            .sort((a, b) => a.year - b.year),
    });
}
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
function buildPayload(): Property {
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

    return {
        id: generatedId,
        name: form.value.name.trim(),
        address: form.value.address.trim(),
        color: form.value.color,
        codePrefix: form.value.codePrefix.trim(),
        price: Number(form.value.price) || 0,
        bedrooms: Number(form.value.bedrooms) || 0,
        bathrooms: Number(form.value.bathrooms) || 0,
        plotSize: Number(form.value.plotSize) || 0,
        coordinates: hasCoordinates ? { lat: Number(latVal), lng: Number(lngVal) } : undefined,
        wifi: wifiSsid || wifiPwd ? { ssid: wifiSsid, pwd: wifiPwd } : undefined,
        available: form.value.available,
        calendarId: form.value.calendarId.trim() || undefined,
        calendarUrl: form.value.calendarUrl.trim() || undefined,
        spreadsheets,
        spreadsheetIds,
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
function handleClosed(): void {
    emit('close');
}
async function handleDeleteProperty(): Promise<void> {
    if (!activeProperty.value?.id || isDeleting.value) return;
    if (!window.confirm(`Delete property ${activeProperty.value.name}?`)) return;

    isDeleting.value = true;
    try {
        await propertyStore.deleteProperty(activeProperty.value.id);
        isOpen.value = false;
        emit('close');
    } finally {
        isDeleting.value = false;
    }
}
function handleSubmit(): void {
    if (isDeleting.value) return;

    hasAttemptedSubmit.value = true;
    if (hasValidationErrors.value) {
        submitAttemptCount.value += 1;
        return;
    }

    const payload = buildPayload();
    if (
        activeProperty.value &&
        serializePropertyForCompare(payload) === serializePropertyForCompare(activeProperty.value)
    ) {
        isOpen.value = false;
        emit('close');
        return;
    }

    emit('save', payload);
}
</script>

<template>
    <AppModal
        v-model="isOpen"
        size="2xl"
        :title="isEditing ? 'Edit Property' : 'Add New Property'"
        :subtitle="modalSubtitle"
        :busy="isDeleting"
        @closed="handleClosed">
        <form
            id="property-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="handleSubmit">
            <div class="flex gap-3">
                <div class="w-full">
                    <TextInput
                        id="name"
                        v-model="form.name"
                        input-label="Property Name"
                        type="text"
                        placeholder="Mai House Jogja - Area"
                        required
                        :error="fieldErrors.name"
                        :shake-key="submitAttemptCount">
                        <template #icon>
                            <House />
                        </template>
                    </TextInput>
                </div>
                <label
                    class="-mt-1 flex cursor-pointer items-center gap-2 sm:flex-col sm:items-center sm:gap-1">
                    <span class="text-xs font-semibold text-zinc-400">Available</span>
                    <input
                        v-model="form.available"
                        class="accent-lime-500"
                        type="checkbox" />
                </label>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <TextInput
                    id="prefix"
                    v-model.trim="form.codePrefix"
                    input-label="Prefix"
                    type="text"
                    placeholder="MHJ"
                    required
                    :error="fieldErrors.codePrefix"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <NotebookTabs />
                    </template>
                </TextInput>
                <div class="group relative w-full">
                    <div
                        class="flex h-9 w-full items-center gap-2 rounded-md border border-white/10 bg-zinc-950/50 shadow-md transition-all group-focus-within:border-lime-300 group-focus-within:ring-2 group-focus-within:ring-zinc-900 group-focus-within:ring-offset-2 group-focus-within:ring-offset-zinc-900 hover:border-white/20 group-focus-within:hover:border-lime-300">
                        <input
                            v-model="form.color"
                            type="color"
                            aria-label="Pick color"
                            class="ml-2.5 h-7 w-9 shrink-0 cursor-pointer bg-transparent p-0.5 outline-none" />
                        <input
                            id="color"
                            v-model="form.color"
                            name="color"
                            placeholder="#000000"
                            class="w-full bg-transparent pr-1 font-mono text-[12.5px] text-zinc-200 outline-none placeholder:text-zinc-600" />
                    </div>

                    <label
                        for="color"
                        class="pointer-events-none absolute top-0 left-3.5 origin-left -translate-y-1/2 bg-zinc-900 px-1.5 text-xs font-medium text-zinc-400 transition-colors duration-150 group-focus-within:text-lime-300">
                        Color
                    </label>
                </div>
                <TextInput
                    id="price"
                    v-model.number="form.price"
                    input-label="Base Price (IDR)"
                    type="number"
                    min="1"
                    placeholder="1000000"
                    required
                    :error="fieldErrors.price"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <BanknoteCheck :size="17" />
                    </template>
                </TextInput>
            </div>

            <TextInput
                id="address"
                v-model="form.address"
                input-label="Address"
                type="text"
                placeholder="Street, subdistrict, city"
                required
                :error="fieldErrors.address"
                :shake-key="submitAttemptCount">
                <template #icon>
                    <MapPinHouse />
                </template>
            </TextInput>

            <div class="space-y-4 rounded-md border border-white/10 bg-zinc-950/40 p-3">
                <span
                    class="block text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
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

                <div>
                    <div class="mb-1 flex items-center justify-between">
                        <span class="text-xs font-medium text-zinc-400">Booking Spreadsheets</span>
                        <button
                            type="button"
                            class="inline-flex cursor-pointer items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-lime-400 transition hover:bg-zinc-800"
                            @click="addSpreadsheetRow">
                            <Plus :size="12" />
                            Add Year
                        </button>
                    </div>

                    <div
                        v-if="form.spreadsheets.length === 0"
                        class="rounded border border-dashed border-white/10 p-2 text-center text-[11px] text-zinc-500">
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
                                class="col-span-3 rounded-md border border-white/10 bg-zinc-950/50 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-lime-500 focus:outline-none sm:col-span-2" />
                            <input
                                v-model.trim="sheet.spreadsheetId"
                                type="text"
                                placeholder="Spreadsheet ID"
                                class="col-span-9 rounded-md border border-white/10 bg-zinc-950/50 px-2.5 py-1.5 font-mono text-xs text-zinc-200 focus:border-lime-500 focus:outline-none sm:col-span-7" />
                            <label
                                class="col-span-9 flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300 sm:col-span-2 sm:justify-center">
                                <input
                                    v-model="sheet.active"
                                    type="checkbox"
                                    class="accent-lime-500" />
                                Active
                            </label>
                            <div class="col-span-3 flex justify-end sm:col-span-1">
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

            <div class="space-y-4 rounded-md border border-white/10 bg-zinc-950/40 p-3">
                <span
                    class="block text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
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
                    v-model.number="form.bedrooms"
                    input-label="Bedrooms"
                    type="number"
                    placeholder="1"
                    min="1"
                    required
                    :error="fieldErrors.bedrooms"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <Bed />
                    </template>
                </TextInput>
                <TextInput
                    id="bathrooms"
                    v-model.number="form.bathrooms"
                    input-label="Bathrooms"
                    type="number"
                    placeholder="1"
                    min="1"
                    required
                    :error="fieldErrors.bathrooms"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <ShowerHead :size="16" />
                    </template>
                </TextInput>
                <TextInput
                    id="size"
                    v-model.number="form.plotSize"
                    input-label="Plot Size m²"
                    type="number"
                    placeholder="100"
                    min="1"
                    required
                    :error="fieldErrors.plotSize"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <RulerDimensionLine />
                    </template>
                </TextInput>
            </div>

            <div class="space-y-4 rounded-md border border-white/10 bg-zinc-950/40 p-3">
                <span
                    class="block text-[11px] font-semibold tracking-wider text-zinc-400 uppercase">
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
                        class="font-mono"
                        placeholder="P4SsW0rD!" />
                </div>
            </div>
        </form>

        <template #footer="{ close }">
            <div
                class="flex items-center gap-3"
                :class="isEditing ? 'justify-between' : 'justify-end'">
                <AppButton
                    v-if="isEditing"
                    label="Delete Property"
                    variant="text"
                    color="rose"
                    class="-ml-2"
                    :disabled="isDeleting"
                    @click="handleDeleteProperty">
                    <template #icon>
                        <Trash />
                    </template>
                </AppButton>
                <div class="flex items-center gap-2">
                    <AppButton
                        label="Cancel"
                        variant="text"
                        :disabled="isDeleting"
                        @click="close" />
                    <AppButton
                        form="property-form"
                        type="submit"
                        :disabled="isDeleting"
                        :label="isEditing ? 'Save Changes' : 'Create Property'" />
                </div>
            </div>
        </template>
    </AppModal>
</template>
