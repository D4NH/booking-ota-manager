<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Coins, Hash, IdCard, Trash, Weight, X } from '@lucide/vue';
import { toast } from 'vue-toastflow';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { getCurrentDate } from '@/utils/date';
import type { PersonalOwner, GoldType, GoldAsset } from '@/types/finance';

import AppButton from '@/components/ui/AppButton.vue';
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

const { itemToEdit = null, owner = 'Danh Nguyen' } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const route = useRoute();
useEscapeKey(closeModal, {
    enabled: isOpen,
    disabled: () => isSubmitting.value,
});
const financeStore = useFinanceStore();
const { editGoldAsset, removeGoldAsset } = useFinanceSync();

const goldOwner = ref<PersonalOwner | 'Shared'>(resolveDefaultOwner());
const goldType = ref<GoldType>('Antam');
const goldGrams = ref<number | null>(null);
const goldTotalCost = ref<number | null>(null);
const goldDate = ref<string>(getCurrentDate());
const goldCert = ref<string>('');
const isSubmitting = ref<boolean>(false);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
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
function closeModal(): void {
    isOpen.value = false;
    emit('closed');
}
async function handleSaveGold(): Promise<void> {
    if (
        isSubmitting.value ||
        !goldGrams.value ||
        goldGrams.value <= 0 ||
        !goldTotalCost.value ||
        goldTotalCost.value <= 0
    ) {
        return;
    }

    isSubmitting.value = true;
    try {
        const payload = {
            owner: goldOwner.value,
            type: goldType.value,
            weightGrams: Number(goldGrams.value),
            buyPriceTotal: Number(goldTotalCost.value),
            purchaseDate: goldDate.value,
            certificateNumber: goldCert.value.trim(),
        };

        if (isEditing.value && itemToEdit) {
            const success = await editGoldAsset(itemToEdit.id, payload);
            if (success) {
                closeModal();
            }
            return;
        }

        await toast.loading(
            async () => {
                await financeStore.addGoldPurchase(payload);
            },
            {
                loading: {
                    title: 'Saving Gold Asset...',
                    description: 'Adding holding to precious metals ledger & local cache.',
                },
                success: {
                    title: 'Gold Holding Added',
                    description: `Logged ${goldGrams.value}g of ${goldType.value} for ${goldOwner.value}.`,
                },
                error: (err: unknown) => ({
                    title: 'Save Failed',
                    description:
                        err instanceof Error ? err.message : 'Failed to write to Google Sheets.',
                }),
            }
        );

        closeModal();
    } catch (err: unknown) {
        console.error('Failed to save gold holding:', err);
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
                    class="w-full max-w-xl animate-in space-y-4 rounded-md border border-mist-800 bg-mist-900 p-4 shadow-lg duration-150 zoom-in-95 fade-in">
                    <div
                        class="-mt-4 -mr-4 -ml-4 flex items-center justify-between rounded-t-md border-b border-mist-800 bg-mist-950/60 p-4">
                        <h2 class="ml-1 text-base font-semibold">
                            {{ isEditing ? 'Edit Gold Holding' : 'Add Gold Holding' }}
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
                                :width="265"
                                input-label="Purchase Date"
                                :select-today-by-default="true" />

                            <TextInput
                                id="goldTotalCost"
                                v-model.number="goldTotalCost"
                                input-label="Total Purchase Cost"
                                type="number"
                                min="1"
                                placeholder="150.000.000"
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
                                <Hash />
                            </template>
                        </TextInput>

                        <div
                            class="flex gap-2"
                            :class="[isEditing ? 'justify-between' : 'justify-end']">
                            <AppButton
                                v-if="isEditing"
                                class="-ml-2"
                                label="Delete Gold"
                                variant="text"
                                color="rose"
                                @click="handleDeleteGold">
                                <template #icon>
                                    <Trash />
                                </template>
                            </AppButton>

                            <div class="flex items-center gap-3">
                                <AppButton
                                    label="Cancel"
                                    variant="text"
                                    @click="closeModal" />
                                <AppButton
                                    color="amber"
                                    type="submit"
                                    :disabled="
                                        isSubmitting ||
                                        !(Number(goldGrams) > 0) ||
                                        !(Number(goldTotalCost) > 0)
                                    "
                                    :label="isEditing ? 'Edit Gold' : 'Add Gold'">
                                    <template
                                        v-if="isSubmitting"
                                        #icon>
                                        <span
                                            class="mx-1 h-3 w-3 animate-spin rounded-full border-2 border-mist-900 border-t-transparent" />
                                    </template>
                                    <span v-if="isSubmitting">Saving..</span>
                                </AppButton>
                            </div>
                        </div>
                    </form>
                </div>
            </div>
        </transition>
    </Teleport>
</template>
