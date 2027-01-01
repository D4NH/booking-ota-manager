<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import { BanknoteCheck, Goal, IdCard, Trash } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import type { SavingGoal, PersonalOwner } from '@/types/finance';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';

interface Props {
    itemToEdit?: SavingGoal | null;
    owner?: PersonalOwner | 'Shared';
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

interface GoalFieldErrors {
    name: string;
    target: string;
}

const OWNER_OPTIONS: readonly SelectOption<PersonalOwner | 'Shared'>[] = [
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Shared', value: 'Shared' },
];

const { itemToEdit = null, owner = null } = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
}>();
const isOpen = defineModel<boolean>({ default: false });

const route = useRoute();
const { createSavingGoal, editSavingGoal, removeSavingGoal } = useFinanceSync();

const goalName = ref<string>('');
const goalOwner = ref<PersonalOwner | 'Shared'>(resolveDefaultOwner());
const goalTarget = ref<number | ''>('');
const goalPriority = ref<number>(1);
const goalDeadline = ref<string>('');
const goalNotes = ref<string>('');
const isSubmitting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
const isDirty = computed<boolean>(() => {
    if (!itemToEdit) return true;
    return (
        goalName.value.trim() !== itemToEdit.name ||
        goalOwner.value !== itemToEdit.owner ||
        Number(goalTarget.value) !== Number(itemToEdit.targetAmount) ||
        (Number(goalPriority.value) || 1) !== (itemToEdit.priority ?? 1) ||
        (goalDeadline.value || '') !== (itemToEdit.deadline || '') ||
        goalNotes.value.trim() !== (itemToEdit.notes || '')
    );
});
const fieldErrors = computed<GoalFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    return {
        name: show && !goalName.value.trim() ? 'Goal name is required' : '',
        target: show && !(Number(goalTarget.value) > 0) ? 'Enter a target amount' : '',
    };
});
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));

watch(
    () => [isOpen.value, itemToEdit, owner, route.query.user] as const,
    ([open, item]) => {
        if (!open) return;

        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;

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
    { immediate: true, flush: 'sync' }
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
function handleClosed(): void {
    emit('closed');
}
async function handleSaveGoal(): Promise<void> {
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
        const payload = {
            name: goalName.value.trim(),
            owner: goalOwner.value,
            targetAmount: Number(goalTarget.value),
            priority: Number(goalPriority.value) || 1,
            deadline: goalDeadline.value || undefined,
            notes: goalNotes.value.trim() || undefined,
        };

        const success =
            isEditing.value && itemToEdit
                ? await editSavingGoal(itemToEdit.id, payload)
                : await createSavingGoal(payload);

        if (success) {
            isOpen.value = false;
            emit('closed');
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
        :title="isEditing ? 'Edit Savings Goal' : 'Add Savings Goal'"
        :busy="isSubmitting"
        @closed="handleClosed">
        <form
            id="saving-goal-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="handleSaveGoal">
            <TextInput
                id="goalName"
                v-model.trim="goalName"
                input-label="Goal Name"
                type="text"
                placeholder="Emergency Fund, Education, Vacation"
                required
                :error="fieldErrors.name"
                :shake-key="submitAttemptCount">
                <template #icon>
                    <Goal />
                </template>
            </TextInput>

            <SelectDropdown
                v-model="goalOwner"
                input-label="Owner"
                required
                :options="OWNER_OPTIONS">
                <template #icon>
                    <IdCard />
                </template>
            </SelectDropdown>

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextInput
                    id="goalTarget"
                    v-model.number="goalTarget"
                    input-label="Target Amount"
                    type="number"
                    min="1"
                    placeholder="10000000"
                    required
                    :error="fieldErrors.target"
                    :shake-key="submitAttemptCount">
                    <template #icon>
                        <BanknoteCheck :size="17" />
                    </template>
                </TextInput>

                <DatePicker
                    v-model="goalDeadline"
                    input-label="Target Deadline (Optional)" />
            </div>

            <TextInput
                id="goalNotes"
                v-model.trim="goalNotes"
                input-label="Notes"
                type="text"
                placeholder="..." />
        </form>

        <template #footer="{ close }">
            <div
                class="flex items-center gap-2"
                :class="isEditing ? 'justify-between' : 'justify-end'">
                <AppButton
                    v-if="isEditing"
                    class="-ml-2"
                    label="Delete Goal"
                    variant="text"
                    color="rose"
                    :disabled="isSubmitting"
                    @click="handleDeleteGoal">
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
                        form="saving-goal-form"
                        color="blue"
                        type="submit"
                        :disabled="isSubmitting"
                        :label="
                            isSubmitting ? 'Saving...' : isEditing ? 'Update Goal' : 'Create Goal'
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
