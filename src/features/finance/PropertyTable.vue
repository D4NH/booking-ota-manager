<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useWindowSize } from '@vueuse/core';
import {
    ArrowRightLeft,
    ChevronLeft,
    ChevronRight,
    Check,
    ListX,
    PenSquare,
    Plus,
    Trash,
} from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { getPropertyStyle } from '@/config/properties';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { useModalStore } from '@/stores/useModalStore';
import type { PropertyFinance } from '@/types/finance';
import type { PropertyId } from '@/types/property';
import { formatDate, getCurrentDate } from '@/utils/date';
import { calculateOwnerPayout, hasOwnerPayoutForBooking } from '@/utils/finance';
import { formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import CardTitle from '@/components/CardTitle.vue';
import TransactionNote from '@/components/TransactionNote.vue';
import PropertyTransactionModal from '@/features/finance/PropertyTransactionModal.vue';

interface Props {
    propertyId?: PropertyId | 'all';
}

const CATEGORY_OPTIONS: readonly string[] = [
    'All categories',
    'Cleaning',
    'Guest Amenities & Toiletries',
    'Food & Beverages',
    'Linens & Soft Goods',
    'Utilities',
    'Connectivity & Media',
    'Garbage Disposal',
    'Property Maintenance',
    'Payout',
    'Furniture',
    'Taxes, Permits & Insurance',
];
const PAGE_SIZE_OPTIONS: readonly number[] = [5, 10, 20, 50];
const TALL_VIEWPORT_HEIGHT_PX = 1031;

const { propertyId = 'piyungan' } = defineProps<Props>();

const bookingStore = useBookingStore();
const financeStore = useFinanceStore();
const modalStore = useModalStore();
const { removePropertyTransaction } = useFinanceSync();
const { filteredPropertyFinances, sheetPropertyFinances } = storeToRefs(financeStore);
const { height } = useWindowSize();

const isModalOpen = ref<boolean>(false);
const filterCategory = ref<string>('All categories');
const editingItem = ref<PropertyFinance | null>(null);
const currentPage = ref<number>(1);
const pageSize = ref<number>(10);
const hasCustomPageSize = ref<boolean>(false);

const defaultPageSize = computed<number>(() => (height.value > TALL_VIEWPORT_HEIGHT_PX ? 20 : 10));
const scopedPropertyFinances = computed<PropertyFinance[]>(() => {
    const list = filteredPropertyFinances.value || [];
    if (propertyId === 'all') return list;
    return list.filter((item) => item.propertyId === propertyId);
});
const displayedTransactions = computed<PropertyFinance[]>(() => {
    if (filterCategory.value === 'All categories') return scopedPropertyFinances.value;
    return scopedPropertyFinances.value.filter((i) => i.category === filterCategory.value);
});
const totalItems = computed<number>(() => displayedTransactions.value.length);
const totalPages = computed<number>(() => Math.ceil(totalItems.value / pageSize.value) || 1);
const paginatedTransactions = computed<PropertyFinance[]>(() => {
    const start = (currentPage.value - 1) * pageSize.value;
    return displayedTransactions.value.slice(start, start + pageSize.value);
});
const startItemIndex = computed<number>(() => {
    if (totalItems.value === 0) return 0;
    return (currentPage.value - 1) * pageSize.value + 1;
});
const endItemIndex = computed<number>(() =>
    Math.min(currentPage.value * pageSize.value, totalItems.value)
);

watch(
    defaultPageSize,
    (newDefault) => {
        if (!hasCustomPageSize.value) {
            pageSize.value = newDefault;
        }
    },
    { immediate: true }
);
watch(
    [filterCategory, pageSize, () => scopedPropertyFinances.value.length, () => propertyId],
    () => {
        currentPage.value = 1;
    }
);

function handlePageSizeChange(): void {
    hasCustomPageSize.value = true;
}
function goToPage(page: number): void {
    if (page >= 1 && page <= totalPages.value) {
        currentPage.value = page;
    }
}
function openAddModal(): void {
    editingItem.value = null;
    isModalOpen.value = true;
}
function openEditModal(item: PropertyFinance): void {
    if (item.id.startsWith('dexie-')) return;
    editingItem.value = item;
    isModalOpen.value = true;
}
function openDexieTransferModal(item: PropertyFinance): void {
    const ownerCut = calculateOwnerPayout(Number(item.amount) || 0);
    const bookingId = item.bookingId?.trim();
    const matchedBooking = bookingId
        ? bookingStore.bookings.find(
              (b) => b.bookingId === bookingId && b.propertyId === item.propertyId
          )
        : undefined;
    const shouldAutoComplete =
        matchedBooking &&
        matchedBooking.status !== 'Completed' &&
        (matchedBooking.status === 'Waiting for payout' ||
            matchedBooking.checkOut <= getCurrentDate());

    modalStore.openTransferModal(
        {
            sourcePropertyId: item.propertyId,
            targetAccount: 'Split',
            amount: ownerCut,
            date: getCurrentDate(),
            notes: bookingId,
        },
        shouldAutoComplete ? matchedBooking : null
    );
}
function handleCloseModal(): void {
    editingItem.value = null;
}
</script>

<template>
    <div class="flex min-h-0 flex-col">
        <div class="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <CardTitle>
                <template #title>Transaction Overview</template>
                <template #subtitle>
                    Bookings auto populated from DexieDB and operational expenses
                </template>
            </CardTitle>
            <div class="flex items-center gap-2">
                <SelectDropdown
                    v-model="filterCategory"
                    input-label=""
                    :options="CATEGORY_OPTIONS" />
                <AppButton
                    label="Add Entry"
                    @click="openAddModal">
                    <template #icon>
                        <Plus />
                    </template>
                </AppButton>
            </div>
        </div>

        <div
            class="flex min-h-0 flex-1 flex-col overflow-auto rounded-md border border-mist-800 bg-mist-900 shadow-md">
            <div
                v-if="displayedTransactions.length === 0"
                class="flex flex-1 flex-col items-center justify-center space-y-1 p-8 text-xs text-mist-400">
                <ListX :size="24" />
                <p>No records for this unit and month</p>
            </div>
            <table
                v-else
                class="w-full min-w-190 table-fixed border-collapse text-left text-sm text-mist-300">
                <thead
                    class="sticky top-0 z-10 border-b border-mist-800 bg-mist-950/60 text-xs font-bold text-mist-400 uppercase backdrop-blur-sm">
                    <tr class="h-12">
                        <th class="w-30 px-4 py-2.5">Date</th>
                        <th class="w-30 px-4 py-2.5">Property</th>
                        <th class="w-52 px-4 py-2.5">Category</th>
                        <th class="w-auto px-4 py-2.5">Source</th>
                        <th class="w-40 px-4 py-2.5 text-right">Amount</th>
                        <th class="w-28 px-4 py-2.5 text-right">Actions</th>
                    </tr>
                </thead>
                <tbody class="divide-y divide-mist-800/60">
                    <tr
                        v-for="item in paginatedTransactions"
                        :key="item.id"
                        class="h-12 hover:bg-mist-800/40">
                        <td class="px-4 py-2.5 font-mono text-xs text-mist-400">
                            {{
                                formatDate(item.date, {
                                    relativeDay: true,
                                    shortMonth: true,
                                    includeYear: true,
                                })
                            }}
                        </td>
                        <td class="h-10 px-4 py-2.5">
                            <div class="flex h-full items-center">
                                <RouterLink
                                    :to="{
                                        name: 'property-detail',
                                        params: { id: item.propertyId },
                                    }"
                                    class="inline-flex items-center"
                                    :class="getPropertyStyle(item.propertyId)">
                                    {{ item.propertyId }}
                                </RouterLink>
                            </div>
                        </td>
                        <td class="truncate px-4 py-2.5 font-medium">
                            {{ item.category }}
                        </td>
                        <td class="truncate px-4 py-2.5 text-mist-400">
                            <div class="flex items-center gap-1.5">
                                <span
                                    v-if="item.id.startsWith('dexie-')"
                                    class="shrink-0 rounded-xs bg-lime-400/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-lime-400">
                                    DEXIE
                                </span>
                                <TransactionNote :notes="item.notes" />
                            </div>
                        </td>
                        <td class="px-4 py-2.5 text-right font-mono font-medium">
                            <div class="group relative inline-flex items-center justify-end">
                                <span
                                    class="pr-1 text-xs"
                                    :class="
                                        item.type === 'income'
                                            ? 'text-emerald-400'
                                            : 'text-rose-400'
                                    ">
                                    {{ item.type === 'income' ? '+' : '-' }}
                                </span>
                                <span class="text-xs">
                                    {{ formatIDR(item.amount) }}
                                </span>

                                <div
                                    v-if="item.category === 'Property Payout'"
                                    class="pointer-events-none absolute top-1/2 right-full z-30 mr-2 w-48 -translate-y-1/2 opacity-0 transition-opacity duration-150 group-hover:pointer-events-auto group-hover:opacity-100">
                                    <div
                                        class="rounded-md border border-mist-800 bg-mist-900 p-2.5 text-xs shadow-md">
                                        <div class="flex items-center justify-between font-mono">
                                            <span class="font-medium text-mist-400">
                                                Payout 15%
                                            </span>
                                            <span class="font-semibold text-mist-200">
                                                {{ formatIDR(calculateOwnerPayout(item.amount)) }}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </td>
                        <td class="h-7 px-2 py-0">
                            <div
                                v-if="!item.id.startsWith('dexie-')"
                                class="flex items-center justify-end">
                                <AppButton
                                    variant="icon"
                                    @click="openEditModal(item)">
                                    <template #icon>
                                        <PenSquare />
                                    </template>
                                </AppButton>
                                <span class="text-mist-700">|</span>
                                <AppButton
                                    variant="icon"
                                    color="rose"
                                    @click="removePropertyTransaction(item.id, item.category)">
                                    <template #icon>
                                        <Trash />
                                    </template>
                                </AppButton>
                            </div>
                            <div
                                v-else
                                class="flex items-center justify-end">
                                <span
                                    v-if="
                                        hasOwnerPayoutForBooking(
                                            sheetPropertyFinances,
                                            item.bookingId
                                        )
                                    "
                                    class="inline-flex items-center gap-1 rounded-xs bg-emerald-400/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                                    <Check class="h-3 w-3" />
                                    PAID
                                </span>
                                <AppButton
                                    v-else
                                    variant="icon"
                                    color="lime"
                                    title="Transfer 15% Owner Payout"
                                    @click="openDexieTransferModal(item)">
                                    <template #icon>
                                        <ArrowRightLeft />
                                    </template>
                                </AppButton>
                            </div>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>

        <div
            v-if="totalItems > 0"
            class="mt-4 flex shrink-0 flex-col items-center justify-between gap-3 text-xs text-mist-400 sm:flex-row">
            <div class="flex items-center gap-3">
                <span>
                    Showing
                    <strong class="font-mono text-mist-200">{{ startItemIndex }}</strong>
                    to
                    <strong class="font-mono text-mist-200">{{ endItemIndex }}</strong>
                    of
                    <strong class="font-mono text-mist-200">{{ totalItems }}</strong>
                    records
                </span>

                <div class="flex items-center gap-1.5">
                    <label for="page-size">Per page:</label>
                    <select
                        id="page-size"
                        v-model="pageSize"
                        class="rounded-md border border-mist-800 bg-mist-950/50 py-0.5 pr-1.5 pl-1 font-mono text-xs text-mist-200 transition-colors hover:border-mist-700 focus:border-lime-500 focus:outline-hidden"
                        @change="handlePageSizeChange">
                        <option
                            v-for="opt in PAGE_SIZE_OPTIONS"
                            :key="opt"
                            :value="opt">
                            {{ opt }}
                        </option>
                    </select>
                </div>
            </div>

            <div class="flex items-center gap-1">
                <button
                    type="button"
                    :disabled="currentPage <= 1"
                    class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-mist-800 bg-mist-800 py-1 pr-3 pl-2 text-xs text-mist-300 shadow-sm transition-colors hover:border-mist-700 disabled:cursor-default disabled:border-0 disabled:opacity-40"
                    @click="goToPage(currentPage - 1)">
                    <ChevronLeft />
                    Prev
                </button>

                <span class="px-3 py-1 text-mist-300">
                    Page <strong class="font-mono text-lime-400">{{ currentPage }}</strong> of
                    <strong class="font-mono">{{ totalPages }}</strong>
                </span>

                <button
                    type="button"
                    :disabled="currentPage >= totalPages"
                    class="inline-flex cursor-pointer items-center gap-1 rounded-md border border-mist-800 bg-mist-800 py-1 pr-2 pl-3 text-xs text-mist-300 shadow-sm transition-colors hover:border-mist-700 disabled:cursor-default disabled:border-0 disabled:opacity-40"
                    @click="goToPage(currentPage + 1)">
                    Next
                    <ChevronRight />
                </button>
            </div>
        </div>

        <PropertyTransactionModal
            v-model="isModalOpen"
            :default-property-id="propertyId"
            :item-to-edit="editingItem"
            @closed="handleCloseModal" />
    </div>
</template>
