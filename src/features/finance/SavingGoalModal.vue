<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Coins, Goal, IdCard, Trash, X } from '@lucide/vue';
import { useEscapeKey } from '@/composables/useEscapeKey';
import { useFinanceSync } from '@/composables/useFinanceSync';
import type { SavingGoal, PersonalOwner } from '@/types/finance';
import AppButton from '@/components/ui/AppButton.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    itemToEdit?: SavingGoal | null;
    owner?: PersonalOwner | 'Shared';
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

const OWNER_OPTIONS: readonly SelectOption<PersonalOwner | 'Shared'>[] = [
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Shared', value: 'Shared' },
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
const { createSavingGoal, editSavingGoal, removeSavingGoal } = useFinanceSync();

const goalName = ref<string>('');
const goalOwner = ref<PersonalOwner | 'Shared'>(resolveDefaultOwner());
const goalTarget = ref<number | ''>('');
const goalPriority = ref<number>(1);
const goalDeadline = ref<string>('');
const goalNotes = ref<string>('');
const isSubmitting = ref<boolean>(false);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));

watch(
    () => [isOpen.value, itemToEdit, owner, route.query.user] as const,
    ([open, item]) => {
        if (!open) return;

        if (item) {
            goalName.value = item.name;
            goalOwner.value = item.owner;
            goalTarget.value = item.targetAmount;
            goalPriority.value = item.priority ?? 1;
            goalDeadline.value = item.deadline || '';
            goalNotes.value = item.notes || '';
        } else {
            goalName.value = '';
            goalOwner.value = resolveDefaultOwner();
            goalTarget.value = '';
            goalPriority.value = 1;
            goalDeadline.value = '';
            goalNotes.value = '';
        }
    },
    { immediate: true }
);

function resolveDefaultOwner(): PersonalOwner | 'Shared' {
    if (owner) return owner;

    const queryUser = String(route.query.user || '').toLowerCase();
    if (queryUser === 'danh') return 'Danh Nguyen';
    if (queryUser === 'citra') return 'Citra Ayu Wardani';
    if (queryUser === 'shared') return 'Shared';

    if (
        String(route.name || route.path)
            .toLowerCase()
            .includes('personal')
    ) {
        return 'Danh Nguyen';
    }

    return 'Shared';
}
function closeModal(): void {
    isOpen.value = false;
    emit('closed');
}
async function handleSaveGoal(): Promise<void> {
    const targetNum = Number(goalTarget.value);
    if (isSubmitting.value || !goalName.value.trim() || !targetNum || targetNum <= 0) return;

    isSubmitting.value = true;
    try {
        const payload = {
            name: goalName.value.trim(),
            owner: goalOwner.value,
            targetAmount: targetNum,
            priority: Number(goalPriority.value) || 1,
            deadline: goalDeadline.value || undefined,
            notes: goalNotes.value.trim() || undefined,
        };

        const success =
            isEditing.value && itemToEdit
                ? await editSavingGoal(itemToEdit.id, payload)
                : await createSavingGoal(payload);

        if (success) {
            closeModal();
        }
    } finally {
        isSubmitting.value = false;
    }
}
async function handleDeleteGoal(): Promise<void> {
    if (!itemToEdit || isSubmitting.value) return;

    isSubmitting.value = true;
    try {
        const deleted = await removeSavingGoal(itemToEdit.id, itemToEdit.name);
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
                            {{ isEditing ? 'Edit Savings Goal' : 'Add Savings Goal' }}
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
                        class="space-y-3.5 text-xs"
                        @submit.prevent="handleSaveGoal">
                        <TextInput
                            id="goalName"
                            v-model.trim="goalName"
                            input-label="Goal Name"
                            type="text"
                            placeholder="Emergency Fund, Education, Vacation"
                            required>
                            <template #icon>
                                <Goal />
                            </template>
                        </TextInput>

                        <SelectDropdown
                            v-model="goalOwner"
                            input-label="Owner"
                            :options="OWNER_OPTIONS">
                            <template #icon>
                                <IdCard />
                            </template>
                        </SelectDropdown>

                        <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                            <TextInput
                                id="goalTarget"
                                v-model.number="goalTarget"
                                input-label="Target Amount"
                                type="number"
                                min="1"
                                placeholder="10.000.000"
                                required>
                                <template #icon>
                                    <Coins />
                                </template>
                            </TextInput>

                            <DatePicker
                                v-model="goalDeadline"
                                :width="261"
                                input-label="Target Deadline (Optional)" />
                        </div>

                        <TextInput
                            id="goalNotes"
                            v-model.trim="goalNotes"
                            input-label="Notes"
                            type="text"
                            placeholder="..." />

                        <div
                            class="flex gap-2"
                            :class="[isEditing ? 'justify-between' : 'justify-end']">
                            <AppButton
                                v-if="isEditing"
                                class="-ml-2"
                                label="Delete Goal"
                                variant="text"
                                color="rose"
                                @click="handleDeleteGoal">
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
                                    color="blue"
                                    type="submit"
                                    :disabled="
                                        isSubmitting ||
                                        !goalName.trim() ||
                                        !(Number(goalTarget) > 0)
                                    "
                                    :label="isEditing ? 'Update Goal' : 'Create Goal'">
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
