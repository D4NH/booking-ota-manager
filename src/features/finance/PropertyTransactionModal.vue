<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { BanknoteCheck, Trash } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { usePropertyStore } from '@/stores/usePropertyStore';
import type { PropertyFinance, PropertyFinanceType, PropertyCategory } from '@/types/finance';
import type { PropertyId } from '@/types/property';
import { getCurrentDate } from '@/utils/date';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface DropdownOption<T = string> {
    label: string;
    value: T;
}

interface PropertyTxFieldErrors {
    propertyId: string;
    date: string;
    amount: string;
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

const formPropertyId = ref<PropertyId | ''>(resolveDefaultPropertyId(defaultPropertyId));
const formType = ref<PropertyFinanceType>('expense');
const formCategory = ref<PropertyCategory>('Supplies');
const formAmount = ref<number | null>(null);
const formDate = ref<string>(getCurrentDate());
const formNotes = ref<string>('');
const isSubmitting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
const isDirty = computed<boolean>(() => {
    if (!itemToEdit) return true;
    return (
        formPropertyId.value !== itemToEdit.propertyId ||
        formType.value !== itemToEdit.type ||
        formCategory.value !== itemToEdit.category ||
        Number(formAmount.value) !== Number(itemToEdit.amount) ||
        formDate.value !== itemToEdit.date ||
        formNotes.value.trim() !== (itemToEdit.notes || '')
    );
});
const fieldErrors = computed<PropertyTxFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    return {
        propertyId: show && !formPropertyId.value ? 'Select a property' : '',
        date: show && !formDate.value ? 'Select a date' : '',
        amount: show && !(Number(formAmount.value) > 0) ? 'Enter a valid amount' : '',
    };
});
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));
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

        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;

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
    { immediate: true, flush: 'sync' }
);

function resolveDefaultPropertyId(propId: PropertyId | 'all' | ''): PropertyId | '' {
    return !propId || propId === 'all' ? '' : propId;
}
function handleClosed(): void {
    emit('closed');
}
async function submitTransaction(): Promise<void> {
    if (isSubmitting.value) return;

    if (isEditing.value && itemToEdit && !isDirty.value) {
        isOpen.value = false;
        emit('closed');
        return;
    }

    hasAttemptedSubmit.value = true;
    if (hasValidationErrors.value || !formPropertyId.value) {
        submitAttemptCount.value += 1;
        return;
    }

    isSubmitting.value = true;
    try {
        const payload = {
            propertyId: formPropertyId.value,
            type: formType.value,
            category: formCategory.value,
            amount: Number(formAmount.value),
            date: formDate.value,
            notes: formNotes.value.trim(),
        };

        const success =
            isEditing.value && itemToEdit
                ? await editPropertyTransaction(itemToEdit.id, payload)
                : await addPropertyTransaction(payload);

        if (success) {
            isOpen.value = false;
            emit('closed');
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
            isOpen.value = false;
            emit('closed');
        }
    } finally {
        isSubmitting.value = false;
    }
}
</script>

<template>
    <AppModal
        v-model="isOpen"
        :title="isEditing ? 'Edit Property Record' : 'Add Property Record'"
        :busy="isSubmitting"
        @closed="handleClosed">
        <form
            id="property-transaction-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="submitTransaction">
            <SelectDropdown
                v-model="formPropertyId"
                input-label="Property Unit"
                required
                :error="fieldErrors.propertyId"
                :shake-key="submitAttemptCount"
                :options="propertyOptions" />

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectDropdown
                    v-model="formType"
                    input-label="Transaction Type"
                    required
                    :options="TRANSACTION_OPTIONS" />

                <SelectDropdown
                    v-model="formCategory"
                    input-label="Category"
                    required
                    :options="CATEGORY_OPTIONS" />
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DatePicker
                    v-model="formDate"
                    input-label="Date"
                    required
                    :error="fieldErrors.date"
                    :shake-key="submitAttemptCount"
                    :select-today-by-default="true" />

                <TextInput
                    id="propertyAmount"
                    v-model.number="formAmount"
                    input-label="Amount"
                    type="number"
                    min="1"
                    placeholder="150000"
                    required
                    :error="fieldErrors.amount"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <BanknoteCheck :size="17" />
                    </template>
                </TextInput>
            </div>

            <TextInput
                id="propertyNotes"
                v-model.trim="formNotes"
                input-label="Notes / Description"
                type="text"
                placeholder="Extra deep cleaning after stay" />
        </form>

        <template #footer="{ close }">
            <div
                class="flex items-center gap-3"
                :class="isEditing ? 'justify-between' : 'justify-end'">
                <AppButton
                    v-if="isEditing"
                    class="-ml-2"
                    label="Delete entry"
                    variant="text"
                    color="rose"
                    :disabled="isSubmitting"
                    @click="handleDeleteEntry">
                    <template #icon>
                        <Trash />
                    </template>
                </AppButton>

                <div class="flex items-center gap-2">
                    <AppButton
                        label="Cancel"
                        variant="text"
                        :disabled="isSubmitting"
                        @click="close" />
                    <AppButton
                        form="property-transaction-form"
                        type="submit"
                        :disabled="isSubmitting"
                        :label="
                            isSubmitting ? 'Saving...' : isEditing ? 'Update Record' : 'Add Record'
                        ">
                        <template
                            v-if="isSubmitting"
                            #icon>
                            <span
                                class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-zinc-900 border-t-transparent" />
                        </template>
                    </AppButton>
                </div>
            </div>
        </template>
    </AppModal>
</template>
