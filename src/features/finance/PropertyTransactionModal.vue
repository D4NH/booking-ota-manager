<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { Coins, Trash, X } from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { getCurrentDate } from '@/utils/date';
import type { PropertyFinance, PropertyFinanceType, PropertyCategory } from '@/types/finance';
import type { PropertyId } from '@/types/property';
import AppButton from '@/components/ui/AppButton.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface DropdownOption<T = string> {
    label: string;
    value: T;
}

interface Props {
    itemToEdit?: PropertyFinance | null;
    defaultPropertyId?: PropertyId | 'all' | '';
}

const TRANSACTION_OPTIONS: readonly DropdownOption<PropertyFinanceType>[] = [
    { label: 'Expense', value: 'expense' },
    { label: 'Income', value: 'income' },
];
const CATEGORY_OPTIONS: readonly string[] = [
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
    'Supplies',
    'Miscellaneous',
];

const { itemToEdit = null, defaultPropertyId = 'piyungan' } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const propertyStore = usePropertyStore();
const { sortedProperties } = storeToRefs(propertyStore);
const { addPropertyTransaction, editPropertyTransaction, removePropertyTransaction } =
    useFinanceSync();
useEscapeKey(closeModal, {
    enabled: isOpen,
    disabled: () => isSubmitting.value,
});

const formPropertyId = ref<PropertyId | ''>(resolveDefaultPropertyId(defaultPropertyId));
const formType = ref<PropertyFinanceType>('expense');
const formCategory = ref<PropertyCategory>('Supplies');
const formAmount = ref<number | null>(null);
const formDate = ref<string>(getCurrentDate());
const formNotes = ref<string>('');
const isSubmitting = ref<boolean>(false);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
const propertyOptions = computed<DropdownOption<PropertyId | ''>[]>(() => {
    const options: DropdownOption<PropertyId | ''>[] = [
        { label: 'Select Property', value: '' },
        ...sortedProperties.value.map((p) => ({
            label: p.name.replace(/^Mai House (?:Jogja|Bali) - /, ''),
            value: p.id,
        })),
    ];

    const currentId = formPropertyId.value;
    if (currentId && !options.some((opt) => opt.value === currentId)) {
        options.push({ label: currentId, value: currentId });
    }

    return options;
});

watch(
    () => [isOpen.value, itemToEdit, defaultPropertyId] as const,
    ([open, item, fallbackPropertyId]) => {
        if (!open) return;

        if (item) {
            formPropertyId.value = item.propertyId as PropertyId;
            formType.value = item.type;
            formCategory.value = item.category;
            formAmount.value = item.amount;
            formDate.value = item.date;
            formNotes.value = item.notes || '';
        } else {
            formPropertyId.value = resolveDefaultPropertyId(fallbackPropertyId);
            formType.value = 'expense';
            formCategory.value = 'Supplies';
            formAmount.value = null;
            formDate.value = getCurrentDate();
            formNotes.value = '';
        }
    },
    { immediate: true }
);

function resolveDefaultPropertyId(propId: PropertyId | 'all' | ''): PropertyId | '' {
    return !propId || propId === 'all' ? '' : propId;
}
function closeModal(): void {
    isOpen.value = false;
    emit('closed');
}
async function submitTransaction(): Promise<void> {
    if (
        isSubmitting.value ||
        !formPropertyId.value ||
        !formAmount.value ||
        formAmount.value <= 0 ||
        !formDate.value
    ) {
        return;
    }

    isSubmitting.value = true;
    try {
        let success = false;

        if (isEditing.value && itemToEdit) {
            success = await editPropertyTransaction(itemToEdit.id, {
                propertyId: formPropertyId.value,
                type: formType.value,
                category: formCategory.value,
                amount: Number(formAmount.value),
                date: formDate.value,
                notes: formNotes.value.trim(),
            });
        } else {
            success = await addPropertyTransaction({
                propertyId: formPropertyId.value,
                type: formType.value,
                category: formCategory.value,
                amount: Number(formAmount.value),
                date: formDate.value,
                notes: formNotes.value.trim(),
            });
        }

        if (success) {
            closeModal();
        }
    } finally {
        isSubmitting.value = false;
    }
}
async function handleDeleteEntry(): Promise<void> {
    const item = itemToEdit;
    if (!item || isSubmitting.value) return;

    isSubmitting.value = true;
    try {
        const success = await removePropertyTransaction(item.id, item.category);
        if (success) {
            closeModal();
        }
    } finally {
        isSubmitting.value = false;
    }
}
</script>

<template>
    <Teleport to="body">
        <transition
            enter-active-class="transition ease-out duration-150"
            enter-from-class="opacity-0"
            enter-to-class="opacity-100"
            leave-active-class="transition ease-in duration-100"
            leave-from-class="opacity-100"
            leave-to-class="opacity-0">
            <div
                v-if="isOpen"
                class="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-mist-950/75 p-4 backdrop-blur-xs">
                <div
                    class="w-full max-w-xl animate-in space-y-4 rounded-md border border-mist-800 bg-mist-900 p-5 shadow-lg duration-150 zoom-in-95 fade-in">
                    <div
                        class="-mt-5 -mr-5 -ml-5 flex items-center justify-between rounded-t-md border-b border-mist-800 bg-mist-950/60 p-4">
                        <h2 class="font-semibold">
                            {{ isEditing ? 'Edit Property Record' : 'Add Property Record' }}
                        </h2>
                        <AppButton
                            variant="icon"
                            @click="closeModal">
                            <template #icon>
                                <X />
                            </template>
                        </AppButton>
                    </div>

                    <form
                        class="space-y-4 text-xs"
                        @submit.prevent="submitTransaction">
                        <SelectDropdown
                            v-model="formPropertyId"
                            input-label="Property Unit"
                            :options="propertyOptions" />

                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <SelectDropdown
                                v-model="formType"
                                input-label="Transaction Type"
                                :options="TRANSACTION_OPTIONS" />

                            <SelectDropdown
                                v-model="formCategory"
                                input-label="Category"
                                :options="CATEGORY_OPTIONS" />
                        </div>

                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <DatePicker
                                v-model="formDate"
                                input-label="Date"
                                :width="261"
                                :select-today-by-default="true" />

                            <TextInput
                                id="propertyAmount"
                                v-model.number="formAmount"
                                input-label="Amount"
                                type="number"
                                min="1"
                                placeholder="150.000"
                                required>
                                <template #icon>
                                    <Coins />
                                </template>
                            </TextInput>
                        </div>

                        <TextInput
                            id="propertyNotes"
                            v-model.trim="formNotes"
                            input-label="Notes / Description"
                            type="text"
                            placeholder="Extra deep cleaning after stay" />

                        <div
                            class="flex gap-3"
                            :class="isEditing ? 'justify-between' : 'justify-end'">
                            <AppButton
                                v-if="isEditing"
                                class="-ml-2"
                                label="Delete entry"
                                variant="text"
                                color="rose"
                                @click="handleDeleteEntry">
                                <template #icon>
                                    <Trash />
                                </template>
                            </AppButton>

                            <div class="flex justify-end gap-2">
                                <AppButton
                                    label="Cancel"
                                    variant="text"
                                    @click="closeModal" />
                                <AppButton
                                    type="submit"
                                    :disabled="
                                        isSubmitting ||
                                        !formPropertyId ||
                                        !formAmount ||
                                        formAmount <= 0
                                    "
                                    :label="isEditing ? 'Update Record' : 'Add Record'">
                                    <template
                                        v-if="isSubmitting"
                                        #icon>
                                        <span
                                            class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-mist-900 border-t-transparent" />
                                    </template>
                                    <span v-if="isSubmitting">Saving...</span>
                                </AppButton>
                            </div>
                        </div>
                    </form>
                </div>
            </div>
        </transition>
    </Teleport>
</template>
