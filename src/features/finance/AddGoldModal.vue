<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { BanknoteCheck, NotebookTabs, IdCard, Trash, Weight } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import type { PersonalOwner, GoldType, GoldAsset } from '@/types/finance';
import { getCurrentDate } from '@/utils/date';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    itemToEdit?: GoldAsset | null;
    owner?: PersonalOwner | 'Shared';
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

interface GoldFieldErrors {
    grams: string;
    totalCost: string;
    date: string;
}

const OWNER_OPTIONS: readonly SelectOption<PersonalOwner | 'Shared'>[] = [
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
    { label: 'Shared', value: 'Shared' },
];
const BASE_GOLD_OPTIONS: readonly SelectOption[] = [
    { label: 'Antam', value: 'Antam' },
    { label: 'Galeri 24', value: 'Galeri 24' },
    { label: 'Semar', value: 'Semar' },
    { label: 'UBS', value: 'UBS' },
];

const { itemToEdit = null, owner = null } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const route = useRoute();
const { addGoldPurchase, editGoldAsset, removeGoldAsset } = useFinanceSync();

const goldOwner = ref<PersonalOwner | 'Shared'>(resolveDefaultOwner());
const goldType = ref<GoldType>('Antam');
const goldGrams = ref<number | null>(null);
const goldTotalCost = ref<number | null>(null);
const goldDate = ref<string>(getCurrentDate());
const goldCert = ref<string>('');
const isSubmitting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
const isDirty = computed<boolean>(() => {
    if (!itemToEdit) return true;
    return (
        goldOwner.value !== itemToEdit.owner ||
        goldType.value !== itemToEdit.type ||
        Number(goldGrams.value) !== Number(itemToEdit.weightGrams) ||
        Number(goldTotalCost.value) !== Number(itemToEdit.buyPriceTotal) ||
        goldDate.value !== itemToEdit.purchaseDate ||
        goldCert.value.trim() !== (itemToEdit.certificateNumber || '')
    );
});
const fieldErrors = computed<GoldFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    return {
        grams: show && !(Number(goldGrams.value) > 0) ? 'Enter a valid weight' : '',
        totalCost: show && !(Number(goldTotalCost.value) > 0) ? 'Enter total cost' : '',
        date: show && !goldDate.value ? 'Select purchase date' : '',
    };
});
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));
const goldOptions = computed<SelectOption[]>(() => {
    const options: SelectOption[] = [...BASE_GOLD_OPTIONS];
    if (goldType.value && !options.some((opt) => opt.value === goldType.value)) {
        options.unshift({ label: goldType.value, value: goldType.value });
    }
    return options;
});

watch(
    () => [isOpen.value, itemToEdit, owner, route.query.user] as const,
    ([open, item]) => {
        if (!open) return;

        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;

        if (item) {
            goldOwner.value = item.owner;
            goldType.value = item.type;
            goldGrams.value = item.weightGrams;
            goldTotalCost.value = item.buyPriceTotal;
            goldDate.value = item.purchaseDate;
            goldCert.value = item.certificateNumber || '';
        } else {
            goldOwner.value = resolveDefaultOwner();
            goldType.value = 'Antam';
            goldGrams.value = null;
            goldTotalCost.value = null;
            goldDate.value = getCurrentDate();
            goldCert.value = '';
        }
    },
    { immediate: true, flush: 'sync' }
);

function resolveDefaultOwner(): PersonalOwner | 'Shared' {
    if (owner) return owner;

    const queryUser = String(route.query.user || '').toLowerCase();
    if (queryUser === 'citra') return 'Citra Ayu Wardani';
    if (queryUser === 'shared') return 'Shared';

    return 'Danh Nguyen';
}
function handleClosed(): void {
    emit('closed');
}
async function handleSaveGold(): Promise<void> {
    if (isSubmitting.value) return;

    if (isEditing.value && itemToEdit && !isDirty.value) {
        isOpen.value = false;
        emit('closed');
        return;
    }

    hasAttemptedSubmit.value = true;
    if (hasValidationErrors.value) {
        submitAttemptCount.value += 1;
        return;
    }

    isSubmitting.value = true;
    try {
        const payload: Omit<GoldAsset, 'id'> = {
            owner: goldOwner.value,
            type: goldType.value,
            weightGrams: Number(goldGrams.value),
            buyPriceTotal: Number(goldTotalCost.value),
            purchaseDate: goldDate.value,
            certificateNumber: goldCert.value.trim(),
        };

        const success =
            isEditing.value && itemToEdit
                ? await editGoldAsset(itemToEdit.id, payload)
                : await addGoldPurchase(payload);

        if (success) {
            isOpen.value = false;
            emit('closed');
        }
    } finally {
        isSubmitting.value = false;
    }
}
async function handleDeleteGold(): Promise<void> {
    if (!itemToEdit || isSubmitting.value) return;

    isSubmitting.value = true;
    try {
        const deleted = await removeGoldAsset(
            itemToEdit.id,
            itemToEdit.type,
            itemToEdit.weightGrams
        );
        if (deleted) {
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
        :title="isEditing ? 'Edit Gold Holding' : 'Add Gold Holding'"
        :busy="isSubmitting"
        @closed="handleClosed">
        <form
            id="gold-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="handleSaveGold">
            <SelectDropdown
                v-model="goldOwner"
                input-label="Owner"
                required
                :options="OWNER_OPTIONS">
                <template #icon>
                    <IdCard />
                </template>
            </SelectDropdown>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectDropdown
                    v-model="goldType"
                    input-label="Brand"
                    required
                    :options="goldOptions" />

                <TextInput
                    id="goldGrams"
                    v-model.number="goldGrams"
                    input-label="Weight (Grams)"
                    type="number"
                    step="any"
                    min="0.01"
                    placeholder="10"
                    required
                    :error="fieldErrors.grams"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <Weight />
                    </template>
                </TextInput>
            </div>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DatePicker
                    v-model="goldDate"
                    input-label="Purchase Date"
                    required
                    :error="fieldErrors.date"
                    :shake-key="submitAttemptCount"
                    :select-today-by-default="true" />

                <TextInput
                    id="goldTotalCost"
                    v-model.number="goldTotalCost"
                    input-label="Total Purchase Cost"
                    type="number"
                    min="1"
                    placeholder="15000000"
                    required
                    :error="fieldErrors.totalCost"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <BanknoteCheck :size="17" />
                    </template>
                </TextInput>
            </div>

            <TextInput
                id="goldCert"
                v-model.trim="goldCert"
                input-label="Certificate / Serial Number (Optional)"
                type="text"
                placeholder="CERT-12345">
                <template #icon>
                    <NotebookTabs />
                </template>
            </TextInput>
        </form>

        <template #footer="{ close }">
            <div
                class="flex items-center gap-2"
                :class="isEditing ? 'justify-between' : 'justify-end'">
                <AppButton
                    v-if="isEditing"
                    class="-ml-2"
                    label="Delete Gold"
                    variant="text"
                    color="rose"
                    :disabled="isSubmitting"
                    @click="handleDeleteGold">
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
                        form="gold-form"
                        color="amber"
                        type="submit"
                        :disabled="isSubmitting"
                        :label="isSubmitting ? 'Saving...' : isEditing ? 'Edit Gold' : 'Add Gold'">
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
