<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { BanknoteCheck, Trash } from '@lucide/vue';
import { useFinanceSync } from '@/composables/useFinanceSync';
import { useFinanceStore } from '@/stores/useFinanceStore';
import {
    CATEGORIES_PERSONAL,
    CATEGORIES_SHARED,
    type TransactionType,
    type PersonalFinance,
    type SharedFinance,
    type PersonalOwner,
    type LoanAccount,
    type OwnerLoanSummary,
    type LoanActionMode,
    type ActiveLoan,
    type SavingsCurrency,
} from '@/types/finance';
import { getCurrentDate, getPreviousMonthName } from '@/utils/date';
import { formatIDR } from '@/utils/money';

import AppButton from '@/components/ui/AppButton.vue';
import AppModal from '@/components/ui/AppModal.vue';
import DatePicker from '@/components/ui/DatePicker.vue';
import SelectDropdown from '@/components/ui/SelectDropdown.vue';
import TextInput from '@/components/ui/TextInput.vue';
import LoanDetailsCard from '@/features/finance/LoanDetailsCard.vue';

interface Props {
    owner?: PersonalOwner | 'Shared';
    itemToEdit?: PersonalFinance | SharedFinance | null;
    activeLoans?: OwnerLoanSummary[];
    initialLoanPreset?: {
        mode: LoanActionMode;
        loanKey?: string;
    } | null;
}

interface SelectOption<T = string> {
    label: string;
    value: T;
}

interface PersonalTxFieldErrors {
    date: string;
    amount: string;
}

interface MappedActiveLoan extends ActiveLoan {
    rawCounterparty: LoanAccount;
}

const DEFAULT_PERSONAL_CATEGORY = 'Food & Drinks';
const DEFAULT_SHARED_CATEGORY = 'Groceries';
const FLEXIBLE_TYPE_CATEGORIES = new Set<string>([
    'loan',
    'other',
    'creditcard',
    'investments',
    'miscellaneous',
]);
const SAVINGS_INSTITUTION_OPTIONS: SelectOption[] = [
    { label: 'BCA', value: 'BCA' },
    { label: 'BCA Forex', value: 'BCA_Forex' },
];
const CURRENCY_OPTIONS: readonly SavingsCurrency[] = ['IDR', 'EUR'];
const BASE_ENTRY_TYPES: SelectOption[] = [
    { label: 'Income', value: 'income' },
    { label: 'Expense', value: 'expense' },
];
const LOAN_ACCOUNTS: readonly SelectOption<LoanAccount>[] = [
    { label: 'Danh Nguyen', value: 'Danh Nguyen' },
    { label: 'Citra Ayu Wardani', value: 'Citra Ayu Wardani' },
    { label: 'Shared', value: 'Shared' },
];

const {
    owner = 'Danh Nguyen',
    itemToEdit = null,
    activeLoans = [],
    initialLoanPreset = null,
} = defineProps<Props>();
const emit = defineEmits<{
    closed: [];
    'delete-item': [PersonalFinance | SharedFinance];
}>();
const isOpen = defineModel<boolean>({ default: false });

const financeStore = useFinanceStore();
const {
    addPersonalTransaction,
    addSharedTransaction,
    editPersonalTransaction,
    editSharedTransaction,
    executePeerLoan,
} = useFinanceSync();
const { isLoading, personalSavings, eurToIdrRate } = storeToRefs(financeStore);

const formType = ref<TransactionType>('expense');
const formCategory = ref<string>(DEFAULT_PERSONAL_CATEGORY);
const formSavingsInstitution = ref<string>('BCA');
const formSavingsCurrency = ref<SavingsCurrency>('IDR');
const formLoanMode = ref<LoanActionMode>('lend');
const formLoanCounterparty = ref<LoanAccount>(getDefaultLoanCounterparty(owner));
const formSelectedLoanKey = ref<string | null>(null);
const formAmount = ref<number | null>(null);
const formDate = ref<string>(getCurrentDate());
const formNotes = ref<string>('');
const isSubmitting = ref<boolean>(false);
const hasAttemptedSubmit = ref<boolean>(false);
const submitAttemptCount = ref<number>(0);

const isEditing = computed<boolean>(() => Boolean(itemToEdit));
const isBusy = computed<boolean>(() => isLoading.value || isSubmitting.value);
const isSavingsCategory = computed<boolean>(
    () => formCategory.value.trim().toLowerCase() === 'savings'
);
const isEurSavings = computed<boolean>(
    () => isSavingsCategory.value && formSavingsCurrency.value === 'EUR'
);
const isDirty = computed<boolean>(() => {
    const prev = itemToEdit;
    if (!prev) return true;

    const baseChanged =
        formType.value !== prev.type ||
        (formCategory.value.trim() || defaultCategory.value) !== prev.category ||
        Number(formAmount.value) !== Number(prev.amount) ||
        formDate.value !== prev.date ||
        formNotes.value.trim() !== (prev.notes || '');

    if (baseChanged || owner === 'Shared') return baseChanged;
    if (!isSavingsCategory.value) return false;

    const prevInst = 'savingsInstitution' in prev ? prev.savingsInstitution || 'BCA' : 'BCA';
    const prevCurrency = resolveCurrencyForInstitution(owner, prevInst);
    return formSavingsInstitution.value !== prevInst || formSavingsCurrency.value !== prevCurrency;
});
const fieldErrors = computed<PersonalTxFieldErrors>(() => {
    const show = hasAttemptedSubmit.value;
    return {
        date: show && !formDate.value ? 'Select a date' : '',
        amount: show && !(Number(formAmount.value) > 0) ? 'Enter a valid amount' : '',
    };
});
const hasValidationErrors = computed<boolean>(() => Object.values(fieldErrors.value).some(Boolean));
const eurPreviewIdr = computed<number>(() => {
    if (!isEurSavings.value || !formAmount.value || formAmount.value <= 0) return 0;
    return Math.round(Number(formAmount.value) * eurToIdrRate.value);
});
const isLoanEntry = computed<boolean>(
    () => !isEditing.value && formCategory.value.trim().toLowerCase() === 'loan'
);
const isTypeDisabled = computed<boolean>(
    () =>
        isLoanEntry.value || !FLEXIBLE_TYPE_CATEGORIES.has(formCategory.value.trim().toLowerCase())
);
const activeAccountLabel = computed<string>(
    () => LOAN_ACCOUNTS.find((acc) => acc.value === owner)?.label ?? owner
);
const loanCounterpartyList = computed<{ id: LoanAccount; name: string }[]>(() =>
    LOAN_ACCOUNTS.filter((acc) => acc.value !== owner).map((acc) => ({
        id: acc.value,
        name: acc.label,
    }))
);
const mappedActiveLoans = computed<MappedActiveLoan[]>(() =>
    activeLoans.map((loan) => {
        const counterpartyLabel =
            LOAN_ACCOUNTS.find((acc) => acc.value === loan.counterparty)?.label ??
            loan.counterparty;
        const isReceivable = loan.remainingBalance > 0;

        return {
            id: loan.key,
            label: isReceivable
                ? `${counterpartyLabel} owes ${activeAccountLabel.value}`
                : `${activeAccountLabel.value} owes ${counterpartyLabel}`,
            counterparty: counterpartyLabel,
            rawCounterparty: loan.counterparty,
            direction: isReceivable ? 'receivable' : 'payable',
            remainingBalance: Math.abs(loan.remainingBalance),
        };
    })
);
const selectedLoan = computed<MappedActiveLoan | undefined>(() =>
    mappedActiveLoans.value.find((loan) => loan.id === formSelectedLoanKey.value)
);
const availableEntryTypes = computed<SelectOption[]>(() => {
    if (itemToEdit?.type === 'fixed_cost') {
        return [...BASE_ENTRY_TYPES, { label: 'Fixed Cost', value: 'fixed_cost' }];
    }
    return BASE_ENTRY_TYPES;
});
const availableCategories = computed<SelectOption[]>(() => {
    const baseList: readonly string[] =
        owner === 'Shared' ? CATEGORIES_SHARED : CATEGORIES_PERSONAL;
    const options: SelectOption[] = baseList.map((category) => ({
        label: category,
        value: category,
    }));
    const existingCategory = itemToEdit?.category?.trim();
    if (existingCategory && !baseList.includes(existingCategory)) {
        options.unshift({
            label: existingCategory,
            value: existingCategory,
        });
    }
    return options;
});
const defaultCategory = computed<string>(() =>
    owner === 'Shared' ? DEFAULT_SHARED_CATEGORY : DEFAULT_PERSONAL_CATEGORY
);
const amountInputLabel = computed<string>(() => {
    if (formCategory.value === 'Loan') return 'Loan Amount';
    if (isEurSavings.value) return 'Amount (EUR)';
    return 'Amount';
});
const submitButtonLabel = computed<string>(() => {
    if (isSubmitting.value) return 'Submitting...';
    if (isEditing.value) return 'Save Changes';
    if (!isLoanEntry.value) return 'Add Entry';
    if (formLoanMode.value === 'payback') return 'Record Payback';
    if (formLoanMode.value === 'borrow') return 'Record Borrowed';
    return 'Create Loan';
});

watch(
    () => [isOpen.value, itemToEdit, owner, initialLoanPreset] as const,
    ([open, item, currentOwner, preset]) => {
        if (!open) return;

        hasAttemptedSubmit.value = false;
        submitAttemptCount.value = 0;

        if (item) {
            const inst =
                'savingsInstitution' in item && item.savingsInstitution
                    ? item.savingsInstitution
                    : 'BCA';
            formType.value = item.type;
            formCategory.value = item.category || defaultCategory.value;
            formAmount.value = item.amount;
            formDate.value = item.date;
            formNotes.value = item.notes || '';
            formSavingsInstitution.value = inst;
            formSavingsCurrency.value = resolveCurrencyForInstitution(currentOwner, inst);
        } else if (preset) {
            formCategory.value = 'Loan';
            formLoanMode.value =
                preset.mode === 'payback' && mappedActiveLoans.value.length === 0
                    ? 'lend'
                    : preset.mode;
            formLoanCounterparty.value = getDefaultLoanCounterparty(currentOwner);
            formSelectedLoanKey.value = preset.loanKey ?? mappedActiveLoans.value[0]?.id ?? null;
            formAmount.value = null;
            formDate.value = getCurrentDate();
            formNotes.value = '';
            formSavingsCurrency.value = 'IDR';
        } else {
            formType.value = 'expense';
            formCategory.value = defaultCategory.value;
            formSavingsInstitution.value = 'BCA';
            formSavingsCurrency.value = resolveCurrencyForInstitution(currentOwner, 'BCA');
            formLoanMode.value = mappedActiveLoans.value.length > 0 ? 'payback' : 'lend';
            formLoanCounterparty.value = getDefaultLoanCounterparty(currentOwner);
            formSelectedLoanKey.value = mappedActiveLoans.value[0]?.id ?? null;
            formAmount.value = null;
            formDate.value = getCurrentDate();
            formNotes.value = '';
        }
    },
    { immediate: true, flush: 'sync' }
);
watch(formSavingsInstitution, (newInst) => {
    if (isSavingsCategory.value) {
        formSavingsCurrency.value = resolveCurrencyForInstitution(owner, newInst);
    }
});
watch(formCategory, (newCat, oldCat) => {
    const normalized = newCat?.trim().toLowerCase() || '';
    const prevNormalized = oldCat?.trim().toLowerCase() || '';

    if (isEditing.value && newCat === itemToEdit?.category) {
        return;
    }

    if (!FLEXIBLE_TYPE_CATEGORIES.has(normalized)) {
        formType.value = 'expense';
    }

    if (!isEditing.value) {
        const autoNote = getCreditcardAutoNote();

        if (normalized === 'creditcard') {
            if (!formNotes.value.trim()) {
                formNotes.value = autoNote;
            }
        } else if (prevNormalized === 'creditcard' && formNotes.value === autoNote) {
            formNotes.value = '';
        }
    }

    if (normalized === 'loan') {
        if (formLoanCounterparty.value === owner) {
            formLoanCounterparty.value = getDefaultLoanCounterparty(owner);
        }
        if (!formSelectedLoanKey.value) {
            formSelectedLoanKey.value = mappedActiveLoans.value[0]?.id ?? null;
        }
    }
});
watch(
    [isLoanEntry, formLoanMode, selectedLoan],
    ([isLoan, mode, loan]) => {
        if (!isLoan) return;

        if (mode === 'lend') {
            formType.value = 'expense';
        } else if (mode === 'borrow') {
            formType.value = 'income';
        } else if (mode === 'payback') {
            formType.value = loan?.direction === 'payable' ? 'expense' : 'income';
        }
    },
    { immediate: true }
);

function setSavingsCurrency(curr: SavingsCurrency): void {
    formSavingsCurrency.value = curr;
}
function resolveCurrencyForInstitution(
    activeOwner: PersonalOwner | 'Shared',
    institution: string
): SavingsCurrency {
    const saved = personalSavings.value.find(
        (s) =>
            s.owner === activeOwner &&
            s.institution.trim().toLowerCase() === institution.trim().toLowerCase()
    );
    if (saved?.currency === 'EUR' || saved?.currency === 'IDR') {
        return saved.currency;
    }
    return institution.trim().toLowerCase() === 'bca_forex' ? 'EUR' : 'IDR';
}
function getDefaultLoanCounterparty(activeOwner: PersonalOwner | 'Shared'): LoanAccount {
    if (activeOwner === 'Danh Nguyen') return 'Citra Ayu Wardani';
    if (activeOwner === 'Citra Ayu Wardani') return 'Danh Nguyen';
    return 'Danh Nguyen';
}
function getCreditcardAutoNote(): string {
    return `Debt ${getPreviousMonthName()}`;
}
function handleClosed(): void {
    emit('closed');
}
async function submitRecord(): Promise<void> {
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
    const resolvedCategory = formCategory.value.trim() || defaultCategory.value;
    const resolvedAmount = Number(formAmount.value);
    const resolvedNotes = formNotes.value.trim();
    const resolvedInstitution = isSavingsCategory.value ? formSavingsInstitution.value : undefined;
    const resolvedCurrency = isSavingsCategory.value ? formSavingsCurrency.value : undefined;

    try {
        let success = false;

        if (isEditing.value && itemToEdit) {
            if (owner === 'Shared') {
                success = await editSharedTransaction(itemToEdit.id, {
                    type: formType.value,
                    category: resolvedCategory,
                    amount: resolvedAmount,
                    date: formDate.value,
                    notes: resolvedNotes,
                });
            } else {
                success = await editPersonalTransaction(itemToEdit.id, {
                    owner,
                    type: formType.value,
                    category: resolvedCategory,
                    amount: resolvedAmount,
                    date: formDate.value,
                    notes: resolvedNotes,
                    savingsInstitution: resolvedInstitution,
                    currency: resolvedCurrency,
                });
            }
        } else if (isLoanEntry.value) {
            const isRepayment = formLoanMode.value === 'payback';
            let fromOwner: LoanAccount;
            let toOwner: LoanAccount;

            if (isRepayment && selectedLoan.value) {
                const otherParty = selectedLoan.value.rawCounterparty;
                fromOwner = selectedLoan.value.direction === 'receivable' ? otherParty : owner;
                toOwner = selectedLoan.value.direction === 'receivable' ? owner : otherParty;
            } else {
                fromOwner = formLoanMode.value === 'borrow' ? formLoanCounterparty.value : owner;
                toOwner = formLoanMode.value === 'borrow' ? owner : formLoanCounterparty.value;
            }

            success = await executePeerLoan({
                fromOwner,
                toOwner,
                amount: resolvedAmount,
                date: formDate.value,
                isRepayment,
                notes: resolvedNotes || undefined,
            });
        } else if (owner === 'Shared') {
            success = await addSharedTransaction({
                type: formType.value,
                category: resolvedCategory,
                amount: resolvedAmount,
                date: formDate.value,
                notes: resolvedNotes,
            });
        } else {
            success = await addPersonalTransaction({
                owner,
                type: formType.value,
                category: resolvedCategory,
                amount: resolvedAmount,
                date: formDate.value,
                notes: resolvedNotes,
                savingsInstitution: resolvedInstitution,
                currency: resolvedCurrency,
            });
        }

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
        :title="`${isEditing ? 'Edit Entry for' : 'Add Entry for'} ${owner}`"
        :busy="isBusy"
        @closed="handleClosed">
        <form
            id="personal-transaction-form"
            class="space-y-6 pt-6"
            novalidate
            @submit.prevent="submitRecord">
            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <SelectDropdown
                    v-model="formType"
                    input-label="Transaction Type"
                    :disabled="isTypeDisabled"
                    :options="availableEntryTypes" />
                <SelectDropdown
                    v-model="formCategory"
                    input-label="Category"
                    required
                    :options="availableCategories" />
            </div>

            <div
                v-if="isSavingsCategory"
                class="space-y-2.5 rounded-md border border-white/10 bg-zinc-950/70 p-3">
                <div class="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div class="min-w-0 flex-1">
                        <SelectDropdown
                            v-model="formSavingsInstitution"
                            input-label="Destination Savings Account"
                            :options="SAVINGS_INSTITUTION_OPTIONS" />
                    </div>

                    <div class="relative z-10 shrink-0">
                        <span class="mb-1 block text-xs font-medium text-zinc-400">Currency</span>
                        <div
                            class="flex h-9 items-center rounded-md border border-white/10 bg-zinc-900 p-0.5 select-none">
                            <button
                                v-for="curr in CURRENCY_OPTIONS"
                                :key="curr"
                                type="button"
                                class="cursor-pointer rounded-xs px-3 py-1 font-mono text-xs font-semibold transition"
                                :class="
                                    formSavingsCurrency === curr
                                        ? 'bg-zinc-800 text-blue-400 shadow-sm'
                                        : 'text-zinc-400 hover:text-zinc-200'
                                "
                                @click="setSavingsCurrency(curr)">
                                {{ curr }}
                            </button>
                        </div>
                    </div>
                </div>

                <p class="font-mono text-[11px] text-zinc-400">
                    Inflows automatically update your Savings breakdown in
                    <span class="font-semibold text-zinc-200">
                        {{ formSavingsCurrency }}
                    </span>
                </p>
            </div>

            <LoanDetailsCard
                v-if="isLoanEntry"
                v-model:mode="formLoanMode"
                v-model:counterparty-id="formLoanCounterparty"
                v-model:selected-loan-id="formSelectedLoanKey"
                :active-loans="mappedActiveLoans"
                :counterparties="loanCounterpartyList" />

            <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DatePicker
                    v-model="formDate"
                    select-today-by-default
                    required
                    :error="fieldErrors.date"
                    :shake-key="submitAttemptCount"
                    input-label="Date" />
                <div>
                    <TextInput
                        id="personalAmount"
                        v-model.number="formAmount"
                        :input-label="amountInputLabel"
                        type="number"
                        :step="isEurSavings ? 'any' : undefined"
                        :decimal-comma="isEurSavings"
                        min="0.01"
                        :placeholder="isEurSavings ? '100,00' : '100000'"
                        required
                        :error="fieldErrors.amount"
                        :shake-key="submitAttemptCount">
                        <template #icon>
                            <BanknoteCheck :size="17" />
                        </template>
                    </TextInput>
                    <p
                        v-if="isEurSavings && eurPreviewIdr > 0 && !fieldErrors.amount"
                        class="mt-1 font-mono text-[11px] text-blue-400">
                        ≈ {{ formatIDR(eurPreviewIdr) }}
                        <span class="text-zinc-500">({{ formatIDR(eurToIdrRate) }}/EUR)</span>
                    </p>
                </div>
            </div>

            <TextInput
                id="personalNotes"
                v-model.trim="formNotes"
                input-label="Notes"
                type="text"
                placeholder="Description, reference..." />
        </form>

        <template #footer="{ close }">
            <div
                class="flex items-center gap-3"
                :class="isEditing ? 'justify-between' : 'justify-end'">
                <AppButton
                    v-if="isEditing && itemToEdit"
                    label="Delete entry"
                    variant="text"
                    color="rose"
                    class="-ml-2"
                    :disabled="isBusy"
                    @click="emit('delete-item', itemToEdit)">
                    <template #icon>
                        <Trash />
                    </template>
                </AppButton>

                <div class="flex items-center gap-2">
                    <AppButton
                        label="Cancel"
                        variant="text"
                        :disabled="isBusy"
                        @click="close" />
                    <AppButton
                        form="personal-transaction-form"
                        type="submit"
                        :disabled="isBusy"
                        :label="submitButtonLabel">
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
