<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Coins, NotebookTabs, IdCard, Trash, Weight } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { getCurrentDate } from '@/utils/date';
import type { PersonalOwner, GoldType, GoldAsset } from '@/types/finance';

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

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
const isValid = computed<boolean>(
    () => Number(goldGrams.value) > 0 && Number(goldTotalCost.value) > 0
);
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
    { immediate: true }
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
    if (isSubmitting.value || !isValid.value) return;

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
            @submit.prevent="handleSaveGold">
            <SelectDropdown
                v-model="goldOwner"
                input-label="Owner"
                :options="OWNER_OPTIONS">
                <template #icon>
                    <IdCard />
                </template>
            </SelectDropdown>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SelectDropdown
                    v-model="goldType"
                    input-label="Brand"
                    :options="goldOptions" />

                <TextInput
                    id="goldGrams"
                    v-model.number="goldGrams"
                    input-label="Weight (Grams)"
                    type="number"
                    step="any"
                    min="0.01"
                    placeholder="10"
                    required>
                    <template #icon>
                        <Weight />
                    </template>
                </TextInput>
            </div>

            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <DatePicker
                    v-model="goldDate"
                    input-label="Purchase Date"
                    :select-today-by-default="true" />

                <TextInput
                    id="goldTotalCost"
                    v-model.number="goldTotalCost"
                    input-label="Total Purchase Cost"
                    type="number"
                    min="1"
                    placeholder="15000000"
                    required>
                    <template #icon>
                        <Coins />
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
                        :disabled="isSubmitting || !isValid"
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
