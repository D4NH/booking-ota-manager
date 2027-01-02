import { defineStore } from 'pinia';
import { ref, shallowRef, computed } from 'vue';
import { db } from '@/db';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { useBookingStore } from '@/stores/useBookingStore';
import { usePropertyFinance } from '@/composables/finance/usePropertyFinance';
import { usePersonalFinance } from '@/composables/finance/usePersonalFinance';
import { getCurrentMonth, normalizeDate } from '@/utils/date';
import {
    REGEX_MHJ_BOOKING,
    capitalize,
    extractBookingIdFromNotes,
    getPreviousMonthStr,
    isDateInMonth,
    sortNewestFirst,
} from '@/utils/finance';
import {
    PERSONAL_OWNERS,
    ACCOUNT_OWNERS,
    TRANSFER_TARGET_ACCOUNTS,
    TRANSACTION_TYPES,
    GOLD_TYPES,
    RECURRENCE_TARGET_LEDGERS,
    RECURRENCE_FREQUENCIES,
    SBN_SERIES,
} from '@/types/finance';
import type {
    PropertyFinance,
    PersonalFinance,
    GoldAsset,
    SharedFinance,
    OwnerTransfer,
    FinanceProperty,
    RecurringTemplate,
    ProjectedRecurringItem,
    SbnInvestment,
    SbnSeries,
    InvestmentPortfolioSummary,
    AccountSbnBreakdown,
    SavingGoal,
    ComputedSavingGoal,
    BrandGoldBreakdown,
    AccountGoldBreakdown,
    PersonalOwner,
    PersonalSavings,
    MeterReading,
    MeterReadingType,
    TransferTargetAccount,
    SavingsCurrency,
    TransactionType,
    GoldType,
    RecurrenceTargetLedger,
    RecurrenceFrequency,
} from '@/types/finance';

interface GoldPriceApiResponse {
    success?: boolean;
    price?: number;
    buybackPerGram?: Record<string, number>;
    tables?: Record<string, Record<string, number>>;
    error?: string;
}

const FINANCE_SHEET_RANGES = {
    properties: "'Properties'!A2:C",
    propertyFinances: "'Property_Transactions'!A2:H",
    personalTransactions: "'Personal_Transactions'!A2:I",
    personalSavings: "'Personal_Savings'!A2:H",
    sharedTransactions: "'Shared_Transactions'!A2:F",
    goldAssets: "'Gold_Assets'!A2:G",
    recurringTemplates: "'Recurring_Templates'!A2:L",
    savingGoals: "'Saving_Goals'!A2:G",
    sbnInvestments: "'SBN_Investments'!A2:K",
    meterReadings: "'Meter_Readings'!A2:E",
} as const;

type FinanceSheetKey = keyof typeof FINANCE_SHEET_RANGES;

const SPREADSHEET_ID = import.meta.env.VITE_FINANCE_SPREADSHEET_ID as string;
const BRAND_COLORS: Record<string, string> = {
    Antam: '#fbbf24',
    UBS: '#f59e0b',
    Semar: '#fde047',
    'Galeri 24': '#38bdf8',
    'Digital Pegadaian': '#34d399',
    Pluang: '#a78bfa',
};
const GOLD_PRICE_CACHE_KEY = 'app_gold_price';
const GOLD_PRICE_TIME_KEY = 'app_gold_price_time';
const GOLD_RATES_CACHE_KEY = 'app_gold_buyback_rates';
const GOLD_TABLES_CACHE_KEY = 'app_gold_buyback_tables';
const DEFAULT_GOLD_PRICE = 2199000;
const EUR_IDR_RATE_KEY = 'app_eur_idr_rate';
const EUR_IDR_TIME_KEY = 'app_eur_idr_time';
const DEFAULT_EUR_IDR_RATE = 17_500;
const REGEX_SBN_TAG = /SR022|SR021|ORI|SBN/i;
const VALID_PERSONAL_OWNERS: ReadonlySet<PersonalOwner> = new Set(PERSONAL_OWNERS);
const VALID_ACCOUNT_OWNERS: ReadonlySet<PersonalOwner | 'Shared'> = new Set(ACCOUNT_OWNERS);
const VALID_TRANSFER_TARGETS: ReadonlySet<TransferTargetAccount> = new Set(
    TRANSFER_TARGET_ACCOUNTS
);
const VALID_TRANSACTION_TYPES: ReadonlySet<TransactionType> = new Set(TRANSACTION_TYPES);
const VALID_GOLD_TYPES: ReadonlySet<GoldType> = new Set(GOLD_TYPES);
const VALID_RECURRENCE_LEDGERS: ReadonlySet<RecurrenceTargetLedger> = new Set(
    RECURRENCE_TARGET_LEDGERS
);
const VALID_RECURRENCE_FREQUENCIES: ReadonlySet<RecurrenceFrequency> = new Set(
    RECURRENCE_FREQUENCIES
);
const VALID_SBN_SERIES: ReadonlySet<SbnSeries> = new Set(SBN_SERIES);

function pickAllowed<T extends string>(raw: unknown, allowed: ReadonlySet<T>, fallback: T): T {
    const value = String(raw ?? '').trim() as T;
    return allowed.has(value) ? value : fallback;
}
function pickOptionalAllowed<T extends string>(
    raw: unknown,
    allowed: ReadonlySet<T>
): T | undefined {
    const value = String(raw ?? '').trim() as T;
    return allowed.has(value) ? value : undefined;
}

function loadCachedJson<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
        return fallback;
    }
}
function parseMeterTimestamp(raw: unknown): { timestamp: string; date: string } {
    const str = String(raw ?? '').trim();
    if (!str) return { timestamp: '', date: '' };

    const timeMatch = str.match(/(\d{1,2}:\d{2}(?::\d{2})?)/);
    const date = normalizeDate(str).slice(0, 10);
    if (!date) return { timestamp: '', date: '' };

    return {
        timestamp: timeMatch ? `${date} ${timeMatch[1]}` : date,
        date,
    };
}
function parseDecimalValue(raw: unknown): number {
    const str = String(raw ?? '').trim();
    if (!str) return 0;

    const cleaned = str.replace(/[^0-9.,-]/g, '');
    const normalized = cleaned.includes('.')
        ? cleaned.replace(/,/g, '')
        : cleaned.replace(',', '.');
    const num = Number(normalized);
    return Number.isNaN(num) ? 0 : num;
}
function getAssetBuybackValuation(
    asset: GoldAsset,
    fallbackPerGram: number,
    brandRates: Record<string, number>,
    brandTables: Record<string, Record<string, number>>
): number {
    const brand = asset.type || 'Other';
    const weight = Number(asset.weightGrams) || 0;
    if (weight <= 0) return 0;

    const exactPrice = brandTables[brand]?.[String(weight)];
    if (exactPrice && exactPrice > 0) {
        return exactPrice;
    }

    const brandPerGram = brandRates[brand];
    if (brandPerGram && brandPerGram > 0) {
        return Math.round(weight * brandPerGram);
    }

    return Math.round(weight * fallbackPerGram);
}
function computeBrandDistribution(
    assets: GoldAsset[],
    fallbackPerGram: number,
    brandRates: Record<string, number>,
    brandTables: Record<string, Record<string, number>>
): BrandGoldBreakdown[] {
    const totalGrams = assets.reduce((sum, a) => sum + Number(a.weightGrams || 0), 0);
    const groups = new Map<
        string,
        { grams: number; cost: number; valuation: number; count: number }
    >();

    for (let i = 0; i < assets.length; i++) {
        const a = assets[i];
        if (!a) continue;
        const brand = a.type || 'Other';
        const existing = groups.get(brand) || { grams: 0, cost: 0, valuation: 0, count: 0 };
        existing.grams += Number(a.weightGrams || 0);
        existing.cost += Number(a.buyPriceTotal || 0);
        existing.valuation += getAssetBuybackValuation(a, fallbackPerGram, brandRates, brandTables);
        existing.count += 1;
        groups.set(brand, existing);
    }

    return Array.from(groups.entries())
        .map(([brand, data]) => {
            const pnl = data.valuation - data.cost;
            const pct = totalGrams > 0 ? Number(((data.grams / totalGrams) * 100).toFixed(1)) : 0;
            const color = BRAND_COLORS[brand] || '#71717a';

            return {
                brand,
                weightGrams: Number(data.grams.toFixed(2)),
                buyPriceTotal: data.cost,
                valuation: data.valuation,
                unrealizedPnL: pnl,
                pctOfTotal: pct,
                certificateCount: data.count,
                color,
            };
        })
        .sort((a, b) => b.weightGrams - a.weightGrams);
}

export const useFinanceStore = defineStore('finance', () => {
    const { appendSheetRow, updateSheetRowById, deleteSheetRowById, batchFetchSheetRows } =
        useGoogleSheets();
    const bookingStore = useBookingStore();

    const properties = shallowRef<FinanceProperty[]>([]);
    const sheetPropertyFinances = shallowRef<PropertyFinance[]>([]);
    const personalFinances = shallowRef<PersonalFinance[]>([]);
    const personalSavings = shallowRef<PersonalSavings[]>([]);
    const sharedFinances = shallowRef<SharedFinance[]>([]);
    const goldAssets = shallowRef<GoldAsset[]>([]);
    const recurringTemplates = shallowRef<RecurringTemplate[]>([]);
    const currentGoldPricePerGram = ref<number>(
        Number(localStorage.getItem(GOLD_PRICE_CACHE_KEY)) || DEFAULT_GOLD_PRICE
    );
    const goldBuybackRates = ref<Record<string, number>>(
        loadCachedJson<Record<string, number>>(GOLD_RATES_CACHE_KEY, {})
    );
    const goldBuybackTables = ref<Record<string, Record<string, number>>>(
        loadCachedJson<Record<string, Record<string, number>>>(GOLD_TABLES_CACHE_KEY, {})
    );
    const lastGoldPriceSync = ref<string>(localStorage.getItem(GOLD_PRICE_TIME_KEY) || '');
    const isFetchingGoldPrice = ref<boolean>(false);
    const sbnInvestments = shallowRef<SbnInvestment[]>([]);
    const savingGoals = shallowRef<SavingGoal[]>([]);
    const eurToIdrRate = ref<number>(
        Number(localStorage.getItem(EUR_IDR_RATE_KEY)) || DEFAULT_EUR_IDR_RATE
    );
    const selectedMonth = ref<string>(getCurrentMonth());
    const isLoading = ref<boolean>(false);
    const error = ref<string | null>(null);
    const meterReadings = shallowRef<MeterReading[]>([]);

    const previousMonth = computed<string>(() => getPreviousMonthStr(selectedMonth.value));

    const propertyDomain = usePropertyFinance(sheetPropertyFinances, selectedMonth, previousMonth);
    const personalDomain = usePersonalFinance(
        personalFinances,
        sharedFinances,
        selectedMonth,
        previousMonth,
        propertyDomain.allPropertyMetrics,
        propertyDomain.allTimePropertyNetAfterDraws,
        propertyDomain.getPropertyFinancialMetrics,
        personalSavings,
        eurToIdrRate
    );

    const transfers = computed<OwnerTransfer[]>(() =>
        sheetPropertyFinances.value
            .filter((item) => item.category === 'Owner Payout Outflow')
            .map((item): OwnerTransfer => {
                const ownerMatch = item.notes.match(
                    /Payout to (Danh Nguyen|Citra Ayu Wardani|Shared)/i
                );
                const targetAccount =
                    item.targetAccount ||
                    (ownerMatch?.[1] as TransferTargetAccount | undefined) ||
                    'Shared';

                return {
                    id: item.id,
                    sourcePropertyId: item.propertyId,
                    targetAccount,
                    amount: Number(item.amount) || 0,
                    date: item.date,
                    notes: item.notes,
                };
            })
    );
    const filteredTransfers = computed<OwnerTransfer[]>(() =>
        transfers.value
            .filter((item) => isDateInMonth(item.date, selectedMonth.value))
            .sort(sortNewestFirst)
    );
    const totalOwnerDraws = computed<number>(() =>
        filteredTransfers.value.reduce((sum, item) => sum + Number(item.amount), 0)
    );

    const activeSbnInvestments = computed<SbnInvestment[]>(() =>
        sbnInvestments.value.filter((s) => s.active)
    );
    const sbnTotalPrincipal = computed<number>(() =>
        activeSbnInvestments.value.reduce((sum, s) => sum + s.principalAmount, 0)
    );
    const sbnMonthlyGrossYield = computed<number>(() =>
        activeSbnInvestments.value.reduce(
            (sum, s) => sum + (s.principalAmount * (s.couponRatePct / 100)) / 12,
            0
        )
    );
    const sbnMonthlyNetYield = computed<number>(() =>
        activeSbnInvestments.value.reduce((sum, s) => {
            const gross = (s.principalAmount * (s.couponRatePct / 100)) / 12;
            return sum + gross * (1 - s.taxRatePct / 100);
        }, 0)
    );
    const sbnCollectedYieldByOwner = computed<Record<PersonalOwner | 'Shared', number>>(() => {
        const totals: Record<PersonalOwner | 'Shared', number> = {
            'Danh Nguyen': 0,
            'Citra Ayu Wardani': 0,
            Shared: 0,
        };

        const sharedList = sharedFinances.value;
        for (let i = 0; i < sharedList.length; i++) {
            const s = sharedList[i];
            if (s && s.type === 'income' && REGEX_SBN_TAG.test(`${s.category} ${s.notes}`)) {
                totals.Shared += Number(s.amount) || 0;
            }
        }

        const personalList = personalFinances.value;
        for (let i = 0; i < personalList.length; i++) {
            const p = personalList[i];
            if (
                p &&
                p.type === 'income' &&
                REGEX_SBN_TAG.test(`${p.category} ${p.notes}`) &&
                Object.prototype.hasOwnProperty.call(totals, p.owner)
            ) {
                totals[p.owner] += Number(p.amount) || 0;
            }
        }

        return totals;
    });
    const sbnTotalCollectedYield = computed<number>(() => {
        const byOwner = sbnCollectedYieldByOwner.value;
        return byOwner.Shared + byOwner['Danh Nguyen'] + byOwner['Citra Ayu Wardani'];
    });
    const sbnAccountAllocation = computed<AccountSbnBreakdown[]>(() => {
        const totalPrincipal = sbnTotalPrincipal.value || 0;
        const activeItemsAll = activeSbnInvestments.value;
        const collectedByOwner = sbnCollectedYieldByOwner.value;

        const accountsConfig: {
            owner: PersonalOwner | 'Shared';
            label: string;
            badgeClass: string;
        }[] = [
            {
                owner: 'Danh Nguyen',
                label: 'Danh',
                badgeClass: 'text-lime-400 bg-lime-400/10 border-lime-400/20',
            },
            {
                owner: 'Citra Ayu Wardani',
                label: 'Citra',
                badgeClass: 'text-sky-300 bg-sky-400/10 border-sky-400/20',
            },
            {
                owner: 'Shared',
                label: 'Shared',
                badgeClass: 'text-amber-300 bg-amber-400/10 border-amber-400/20',
            },
        ];

        return accountsConfig.map(({ owner, label, badgeClass }) => {
            const activeItems = activeItemsAll.filter((s) => s.owner === owner);
            const principal = activeItems.reduce(
                (sum, s) => sum + (Number(s.principalAmount) || 0),
                0
            );
            const grossYield = activeItems.reduce(
                (sum, s) => sum + (s.principalAmount * (s.couponRatePct / 100)) / 12,
                0
            );
            const netYield = activeItems.reduce((sum, s) => {
                const gross = (s.principalAmount * (s.couponRatePct / 100)) / 12;
                return sum + gross * (1 - s.taxRatePct / 100);
            }, 0);

            const pctOfTotal =
                totalPrincipal > 0 ? Number(((principal / totalPrincipal) * 100).toFixed(1)) : 0;

            return {
                owner,
                label,
                badgeClass,
                principalAmount: principal,
                monthlyGrossYield: Math.round(grossYield),
                monthlyNetYield: Math.round(netYield),
                totalCollectedYield: collectedByOwner[owner],
                pctOfTotal,
                activeCount: activeItems.length,
                investments: activeItems,
            };
        });
    });

    const totalGoldGrams = computed<number>(() =>
        goldAssets.value.reduce((sum, item) => sum + Number(item.weightGrams), 0)
    );
    const totalGoldCostBasis = computed<number>(() =>
        goldAssets.value.reduce((sum, item) => sum + Number(item.buyPriceTotal), 0)
    );
    const goldBrandAllocation = computed<BrandGoldBreakdown[]>(() =>
        computeBrandDistribution(
            goldAssets.value,
            currentGoldPricePerGram.value,
            goldBuybackRates.value,
            goldBuybackTables.value
        )
    );
    const estimatedGoldMarketValue = computed<number>(() =>
        goldBrandAllocation.value.reduce((sum, brand) => sum + brand.valuation, 0)
    );
    const goldUnrealizedPnL = computed<number>(
        () => estimatedGoldMarketValue.value - totalGoldCostBasis.value
    );
    const goldPnLPct = computed<number>(() => {
        if (totalGoldCostBasis.value === 0) return 0;
        return Number(((goldUnrealizedPnL.value / totalGoldCostBasis.value) * 100).toFixed(1));
    });
    const goldAccountAllocation = computed<AccountGoldBreakdown[]>(() => {
        const totalReserveGrams = totalGoldGrams.value || 0;

        const accountsConfig: {
            owner: PersonalOwner | 'Shared';
            label: string;
            badgeClass: string;
        }[] = [
            {
                owner: 'Danh Nguyen',
                label: 'Danh',
                badgeClass: 'text-lime-400 bg-lime-400/10 border-lime-400/20',
            },
            {
                owner: 'Citra Ayu Wardani',
                label: 'Citra',
                badgeClass: 'text-sky-300 bg-sky-400/10 border-sky-400/20',
            },
            {
                owner: 'Shared',
                label: 'Shared',
                badgeClass: 'text-amber-300 bg-amber-400/10 border-amber-400/20',
            },
        ];

        return accountsConfig.map(({ owner, label, badgeClass }) => {
            const accountAssets = goldAssets.value.filter((a) => a.owner === owner);
            const grams = accountAssets.reduce((sum, a) => sum + Number(a.weightGrams || 0), 0);
            const costBasis = accountAssets.reduce(
                (sum, a) => sum + Number(a.buyPriceTotal || 0),
                0
            );
            const accountBrands = computeBrandDistribution(
                accountAssets,
                currentGoldPricePerGram.value,
                goldBuybackRates.value,
                goldBuybackTables.value
            );
            const valuation = accountBrands.reduce((sum, b) => sum + b.valuation, 0);
            const pnl = valuation - costBasis;
            const pnlPct = costBasis > 0 ? Number(((pnl / costBasis) * 100).toFixed(1)) : 0;
            const pctOfTotal =
                totalReserveGrams > 0 ? Number(((grams / totalReserveGrams) * 100).toFixed(1)) : 0;

            return {
                owner,
                label,
                badgeClass,
                weightGrams: Number(grams.toFixed(2)),
                buyPriceTotal: costBasis,
                valuation,
                unrealizedPnL: pnl,
                pnLPct: pnlPct,
                pctOfTotal,
                certificateCount: accountAssets.length,
                brands: accountBrands,
            };
        });
    });

    const portfolioSummary = computed<InvestmentPortfolioSummary>(() => {
        const totalVal = sbnTotalPrincipal.value + estimatedGoldMarketValue.value;
        return {
            sbnTotalPrincipal: sbnTotalPrincipal.value,
            sbnMonthlyGrossYield: sbnMonthlyGrossYield.value,
            sbnMonthlyNetYield: sbnMonthlyNetYield.value,
            sbnTotalCollectedYield: sbnTotalCollectedYield.value,
            goldTotalGrams: totalGoldGrams.value,
            goldTotalCostBasis: totalGoldCostBasis.value,
            goldCurrentValuation: estimatedGoldMarketValue.value,
            goldUnrealizedPnL: goldUnrealizedPnL.value,
            goldPnLPct: goldPnLPct.value,
            totalPortfolioValue: totalVal,
        };
    });
    const dynamicAllocatedGoals = computed<ComputedSavingGoal[]>(() => {
        const pools: Record<string, number> = {
            'Danh Nguyen': 0,
            'Citra Ayu Wardani': 0,
            Shared: 0,
        };

        personalDomain.dynamicSavingsAccounts.value.forEach((acc) => {
            if (acc.currency === 'EUR') return;

            const owner = acc.owner || 'Shared';
            pools[owner] = (pools[owner] || 0) + Math.max(0, Number(acc.balance) || 0);
        });

        const remainingPools: Record<string, number> = { ...pools };

        const sortedGoals = [...savingGoals.value].sort((a, b) => {
            const pA = a.priority ?? 99;
            const pB = b.priority ?? 99;
            if (pA !== pB) return pA - pB;
            return (a.deadline || '9999').localeCompare(b.deadline || '9999');
        });

        return sortedGoals.map((goal): ComputedSavingGoal => {
            const ownerPool = remainingPools[goal.owner] ?? 0;
            const needed = goal.targetAmount;
            const allocated = Math.min(ownerPool, needed);

            remainingPools[goal.owner] = Math.max(0, ownerPool - allocated);

            const progressPct =
                needed > 0 ? Math.min(100, Math.round((allocated / needed) * 100)) : 0;
            const isCompleted = allocated >= needed;

            return {
                ...goal,
                allocatedAmount: allocated,
                progressPct,
                isCompleted,
                remainingAmount: Math.max(0, needed - allocated),
            };
        });
    });

    const monthlyProjectedRecurring = computed<ProjectedRecurringItem[]>(() => {
        const cycle = selectedMonth.value;
        const currentMonthNumber = Number(cycle.split('-')[1]);

        const applicableTemplates = recurringTemplates.value.filter((t) => {
            if (!t.active) return false;
            if (t.frequency === 'yearly') {
                return Number(t.dueMonthOfYear) === currentMonthNumber;
            }
            return true;
        });

        if (!applicableTemplates.length) return [];

        const propSet = new Set(
            propertyDomain.filteredPropertyFinances.value.map(
                (p) => `${p.category.toLowerCase().trim()}_${Math.round(p.amount)}`
            )
        );
        const sharedSet = new Set(
            personalDomain.filteredSharedFinances.value.map(
                (s) => `${s.category.toLowerCase().trim()}_${Math.round(s.amount)}`
            )
        );
        const personalSet = new Set(
            personalDomain.filteredPersonalFinances.value.map(
                (p) => `${p.owner}_${p.category.toLowerCase().trim()}_${Math.round(p.amount)}`
            )
        );

        return applicableTemplates.map((template) => {
            const dayStr = String(Math.min(Math.max(template.dueDayOfMonth, 1), 28)).padStart(
                2,
                '0'
            );
            const dueDate = `${cycle}-${dayStr}`;
            const keyBase = `${template.category.toLowerCase().trim()}_${Math.round(template.amount)}`;

            let isSettled = false;
            if (template.targetLedger === 'Property') isSettled = propSet.has(keyBase);
            else if (template.targetLedger === 'Shared') isSettled = sharedSet.has(keyBase);
            else if (template.targetLedger === 'Personal' && template.owner) {
                isSettled = personalSet.has(`${template.owner}_${keyBase}`);
            }

            return { ...template, cycleMonth: cycle, dueDate, isSettled };
        });
    });
    const recurringMetrics = computed<{
        incomeList: ProjectedRecurringItem[];
        expenseList: ProjectedRecurringItem[];
        pendingIncome: number;
        pendingExpense: number;
        spread: number;
    }>(() => {
        let pendingIncome = 0;
        let pendingExpense = 0;
        const incomeList: ProjectedRecurringItem[] = [];
        const expenseList: ProjectedRecurringItem[] = [];

        const projected = monthlyProjectedRecurring.value;
        for (let i = 0; i < projected.length; i++) {
            const item = projected[i];
            if (!item) continue;
            if (item.type === 'income') {
                incomeList.push(item);
                if (!item.isSettled) pendingIncome += item.amount;
            } else {
                expenseList.push(item);
                if (!item.isSettled) pendingExpense += item.amount;
            }
        }
        return {
            incomeList,
            expenseList,
            pendingIncome,
            pendingExpense,
            spread: pendingIncome - pendingExpense,
        };
    });

    async function recordOwnerTransfer(
        payload: Omit<OwnerTransfer, 'id'> & { splitAmounts?: { danh: number; citra: number } }
    ): Promise<void> {
        const cleanDate = normalizeDate(payload.date);
        const sourceProperty = capitalize(payload.sourcePropertyId);
        const amount = Number(payload.amount);
        const trimmedNotes = (payload.notes || '').replace(REGEX_MHJ_BOOKING, '$1').trim();
        const createdAt = new Date().toISOString();
        const noteSuffix = trimmedNotes ? ` - ${trimmedNotes}` : '';
        const targetNote = `Payout from ${sourceProperty}${noteSuffix}`;

        if (payload.targetAccount === 'Split') {
            const owners: PersonalOwner[] = ['Danh Nguyen', 'Citra Ayu Wardani'];
            const tasks: Promise<unknown>[] = [];
            const newPropEntries: PropertyFinance[] = [];
            const newPersonalEntries: PersonalFinance[] = [];

            for (const owner of owners) {
                const ownerAmount = payload.splitAmounts
                    ? owner === 'Danh Nguyen'
                        ? Number(payload.splitAmounts.danh)
                        : Number(payload.splitAmounts.citra)
                    : amount;
                if (!(ownerAmount > 0)) continue;

                const outflowId = crypto.randomUUID();
                const entryId = crypto.randomUUID();
                const noteText = [`Payout to ${owner}`, trimmedNotes].filter(Boolean).join(' - ');

                newPropEntries.push({
                    id: outflowId,
                    propertyId: payload.sourcePropertyId,
                    bookingId: extractBookingIdFromNotes(noteText),
                    type: 'expense',
                    category: 'Owner Payout Outflow',
                    amount: ownerAmount,
                    date: cleanDate,
                    notes: noteText,
                    targetAccount: owner,
                    createdAt,
                });
                newPersonalEntries.push({
                    id: entryId,
                    owner,
                    type: 'income',
                    category: 'Owner Payout',
                    amount: ownerAmount,
                    date: cleanDate,
                    notes: targetNote,
                    savingsInstitution: '',
                    createdAt,
                });

                tasks.push(
                    appendSheetRow(
                        SPREADSHEET_ID,
                        [
                            outflowId,
                            payload.sourcePropertyId,
                            'expense',
                            'Owner Payout Outflow',
                            ownerAmount,
                            cleanDate,
                            noteText,
                            owner,
                        ],
                        "'Property_Transactions'!A1"
                    ),
                    appendSheetRow(
                        SPREADSHEET_ID,
                        [
                            entryId,
                            owner,
                            'income',
                            'Owner Payout',
                            ownerAmount,
                            cleanDate,
                            targetNote,
                            '',
                            '',
                        ],
                        "'Personal_Transactions'!A1"
                    )
                );
            }

            await Promise.all(tasks);
            sheetPropertyFinances.value = [...sheetPropertyFinances.value, ...newPropEntries];
            personalFinances.value = [...personalFinances.value, ...newPersonalEntries];

            await Promise.all([
                db.propertyFinances.bulkPut(newPropEntries),
                db.personalFinances.bulkPut(newPersonalEntries),
            ]);
            return;
        }

        const outflowId = crypto.randomUUID();
        const entryId = crypto.randomUUID();
        const noteText = [`Payout to ${payload.targetAccount}`, trimmedNotes]
            .filter(Boolean)
            .join(' - ');

        const newPropEntry: PropertyFinance = {
            id: outflowId,
            propertyId: payload.sourcePropertyId,
            bookingId: extractBookingIdFromNotes(noteText),
            type: 'expense',
            category: 'Owner Payout Outflow',
            amount,
            date: cleanDate,
            notes: noteText,
            targetAccount: payload.targetAccount,
            createdAt,
        };

        const targetTask =
            payload.targetAccount === 'Shared'
                ? appendSheetRow(
                      SPREADSHEET_ID,
                      [entryId, 'income', 'Mai House Jogja Share', amount, cleanDate, targetNote],
                      "'Shared_Transactions'!A1"
                  )
                : appendSheetRow(
                      SPREADSHEET_ID,
                      [
                          entryId,
                          payload.targetAccount,
                          'income',
                          'Owner Payout',
                          amount,
                          cleanDate,
                          targetNote,
                          '',
                          '',
                      ],
                      "'Personal_Transactions'!A1"
                  );

        await Promise.all([
            appendSheetRow(
                SPREADSHEET_ID,
                [
                    outflowId,
                    payload.sourcePropertyId,
                    'expense',
                    'Owner Payout Outflow',
                    amount,
                    cleanDate,
                    noteText,
                    payload.targetAccount,
                ],
                "'Property_Transactions'!A1"
            ),
            targetTask,
        ]);

        sheetPropertyFinances.value = [...sheetPropertyFinances.value, newPropEntry];

        if (payload.targetAccount === 'Shared') {
            const newSharedEntry: SharedFinance = {
                id: entryId,
                type: 'income',
                category: 'Mai House Jogja Share',
                amount,
                date: cleanDate,
                notes: targetNote,
                createdAt,
            };
            sharedFinances.value = [...sharedFinances.value, newSharedEntry];
            await Promise.all([
                db.propertyFinances.put(newPropEntry),
                db.sharedFinances.put(newSharedEntry),
            ]);
        } else {
            const newPersonalEntry: PersonalFinance = {
                id: entryId,
                owner: payload.targetAccount,
                type: 'income',
                category: 'Owner Payout',
                amount,
                date: cleanDate,
                notes: targetNote,
                savingsInstitution: '',
                createdAt,
            };
            personalFinances.value = [...personalFinances.value, newPersonalEntry];
            await Promise.all([
                db.propertyFinances.put(newPropEntry),
                db.personalFinances.put(newPersonalEntry),
            ]);
        }
    }
    async function deletePropertyTransaction(id: string): Promise<void> {
        if (id.startsWith('dexie-')) {
            throw new Error('This transaction is auto-populated from Dexie bookings.');
        }

        const targetItem = sheetPropertyFinances.value.find((i) => i.id === id);
        if (!targetItem) return;

        await deleteSheetRowById(SPREADSHEET_ID, id, 'Property_Transactions');
        sheetPropertyFinances.value = sheetPropertyFinances.value.filter((i) => i.id !== id);
        await db.propertyFinances.delete(id);

        if (targetItem.category === 'Owner Payout Outflow') {
            const targetDate = targetItem.date;
            const targetAmount = Number(targetItem.amount);
            const ownerMatch = targetItem.notes.match(
                /Payout to (Danh Nguyen|Citra Ayu Wardani|Shared)/i
            );
            const matchByTarget = (row: {
                date: string;
                type: string;
                amount: number;
                notes: string;
            }): boolean => {
                if (row.type !== 'income') return false;
                if (targetItem.bookingId) {
                    return row.notes.includes(targetItem.bookingId);
                }
                return row.date === targetDate && Math.abs(Number(row.amount) - targetAmount) < 100;
            };
            const recipient = targetItem.targetAccount || ownerMatch?.[1] || null;
            if (!recipient) return;

            if (recipient === 'Shared') {
                const matchingShared = sharedFinances.value.find(matchByTarget);
                if (matchingShared) {
                    await deleteSheetRowById(
                        SPREADSHEET_ID,
                        matchingShared.id,
                        'Shared_Transactions'
                    );
                    sharedFinances.value = sharedFinances.value.filter(
                        (s) => s.id !== matchingShared.id
                    );
                    await db.sharedFinances.delete(matchingShared.id);
                }
            } else {
                const matchingPersonal = personalFinances.value.find(
                    (p) => p.owner === recipient && matchByTarget(p)
                );
                if (matchingPersonal) {
                    await deleteSheetRowById(
                        SPREADSHEET_ID,
                        matchingPersonal.id,
                        'Personal_Transactions'
                    );
                    personalFinances.value = personalFinances.value.filter(
                        (p) => p.id !== matchingPersonal.id
                    );
                    await db.personalFinances.delete(matchingPersonal.id);
                }
            }
        }
    }

    async function addGoldPurchase(payload: Omit<GoldAsset, 'id'>): Promise<void> {
        const id = crypto.randomUUID();
        const record: GoldAsset = { ...payload, id };
        await appendSheetRow(
            SPREADSHEET_ID,
            [
                id,
                record.owner,
                record.type,
                record.weightGrams,
                record.buyPriceTotal,
                record.purchaseDate,
                record.certificateNumber || '',
            ],
            "'Gold_Assets'!A1"
        );
        goldAssets.value = [...goldAssets.value, record];
        await db.goldAssets.put(record);
    }
    async function updateGoldAsset(id: string, payload: Omit<GoldAsset, 'id'>): Promise<void> {
        const cleanDate = normalizeDate(payload.purchaseDate);
        const updatedRecord: GoldAsset = {
            ...payload,
            id,
            purchaseDate: cleanDate,
            weightGrams: Number(payload.weightGrams),
            buyPriceTotal: Number(payload.buyPriceTotal),
            certificateNumber: payload.certificateNumber?.trim() || '',
        };

        await updateSheetRowById(
            SPREADSHEET_ID,
            id,
            [
                id,
                updatedRecord.owner,
                updatedRecord.type,
                updatedRecord.weightGrams,
                updatedRecord.buyPriceTotal,
                cleanDate,
                updatedRecord.certificateNumber || '',
            ],
            'Gold_Assets'
        );

        goldAssets.value = goldAssets.value.map((g) => (g.id === id ? updatedRecord : g));
        if (db.goldAssets) {
            await db.goldAssets.put(updatedRecord).catch(() => {});
        }
    }
    async function deleteGoldAsset(id: string): Promise<void> {
        await deleteSheetRowById(SPREADSHEET_ID, id, 'Gold_Assets');
        goldAssets.value = goldAssets.value.filter((g) => g.id !== id);
        if (db.goldAssets) {
            await db.goldAssets.delete(id).catch(() => {});
        }
    }
    async function fetchLiveGoldPrice(force = false): Promise<number> {
        const lastSync = Number(localStorage.getItem(GOLD_PRICE_TIME_KEY)) || 0;
        const oneHourMs = 60 * 60 * 1000;

        if (
            !force &&
            Date.now() - lastSync < oneHourMs &&
            currentGoldPricePerGram.value > 0 &&
            Object.keys(goldBuybackRates.value).length > 0
        ) {
            return currentGoldPricePerGram.value;
        }

        const workerUrl = import.meta.env.VITE_GOLD_PRICE_API_URL as string | undefined;
        if (!workerUrl) {
            console.warn('[Gold Price Sync] Missing VITE_GOLD_PRICE_API_URL configuration.');
            return currentGoldPricePerGram.value;
        }

        isFetchingGoldPrice.value = true;
        try {
            const separator = workerUrl.includes('?') ? '&' : '?';
            const requestUrl = force ? `${workerUrl}${separator}refresh=true` : workerUrl;

            const res = await fetch(requestUrl);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            const json = (await res.json()) as GoldPriceApiResponse;

            if (json.success === false) {
                throw new Error(json.error || 'Worker failed to resolve gold price.');
            }

            const livePrice = Number(json.price) || 0;

            if (livePrice >= 1_500_000 && livePrice <= 10_000_000) {
                currentGoldPricePerGram.value = livePrice;
                if (json.buybackPerGram) {
                    goldBuybackRates.value = json.buybackPerGram;
                    localStorage.setItem(GOLD_RATES_CACHE_KEY, JSON.stringify(json.buybackPerGram));
                }
                if (json.tables) {
                    goldBuybackTables.value = json.tables;
                    localStorage.setItem(GOLD_TABLES_CACHE_KEY, JSON.stringify(json.tables));
                }

                lastGoldPriceSync.value = new Date().toISOString();
                localStorage.setItem(GOLD_PRICE_CACHE_KEY, String(livePrice));
                localStorage.setItem(GOLD_PRICE_TIME_KEY, String(Date.now()));
                return livePrice;
            }

            return currentGoldPricePerGram.value;
        } catch (err: unknown) {
            console.warn(
                '[Gold Price Sync] Failed to fetch live buyback price from worker, using cached fallback:',
                err
            );
            return currentGoldPricePerGram.value;
        } finally {
            isFetchingGoldPrice.value = false;
        }
    }
    function setGoldPricePerGram(newPrice: number): void {
        if (newPrice > 0) {
            currentGoldPricePerGram.value = newPrice;
            localStorage.setItem(GOLD_PRICE_CACHE_KEY, String(newPrice));
        }
    }

    async function settleRecurringItem(item: ProjectedRecurringItem): Promise<void> {
        if (item.isSettled) return;
        const itemNote = item.notes?.trim() || item.category;
        const prefix =
            item.category.trim().toLowerCase() === 'savings' ? '[SAVINGS]' : '[RECURRING]';
        const formattedNotes = `${prefix} ${itemNote}`.trim();

        if (item.targetLedger === 'Property') {
            await propertyDomain.addPropertyTransaction({
                propertyId: item.propertyId || 'piyungan',
                type: item.type === 'income' ? 'income' : 'expense',
                category: item.category,
                amount: item.amount,
                date: item.dueDate,
                notes: formattedNotes,
            });
        } else if (item.targetLedger === 'Shared') {
            await personalDomain.addSharedTransaction({
                type: item.type,
                category: item.category,
                amount: item.amount,
                date: item.dueDate,
                notes: formattedNotes,
            });
        } else if (item.targetLedger === 'Personal' && item.owner) {
            await personalDomain.addPersonalTransaction({
                owner: item.owner,
                type: item.type,
                category: item.category,
                amount: item.amount,
                date: item.dueDate,
                notes: formattedNotes,
            });
        }
    }

    async function addSavingGoal(payload: Omit<SavingGoal, 'id'>): Promise<void> {
        const id = `GOAL-${Date.now()}-${crypto.randomUUID().slice(0, 4)}`;
        const newGoal: SavingGoal = {
            ...payload,
            id,
            targetAmount: Number(payload.targetAmount),
            priority: Number(payload.priority) || 1,
        };

        await appendSheetRow(
            SPREADSHEET_ID,
            [
                newGoal.id,
                newGoal.name,
                newGoal.owner,
                newGoal.targetAmount,
                newGoal.priority ?? 1,
                newGoal.deadline || '',
                newGoal.notes || '',
            ],
            "'Saving_Goals'!A1"
        );

        savingGoals.value = [...savingGoals.value, newGoal];

        if (db.savingGoals) {
            await db.savingGoals
                .put(newGoal)
                .catch((e) => console.warn('Dexie goal save error:', e));
        }
    }
    async function updateSavingGoal(id: string, payload: Omit<SavingGoal, 'id'>): Promise<void> {
        const updatedGoal: SavingGoal = {
            ...payload,
            id,
            targetAmount: Number(payload.targetAmount),
            priority: Number(payload.priority) || 1,
            deadline: payload.deadline ? normalizeDate(payload.deadline) : undefined,
            notes: payload.notes?.trim() || '',
        };

        await updateSheetRowById(
            SPREADSHEET_ID,
            id,
            [
                updatedGoal.id,
                updatedGoal.name,
                updatedGoal.owner,
                updatedGoal.targetAmount,
                updatedGoal.priority ?? 1,
                updatedGoal.deadline || '',
                updatedGoal.notes || '',
            ],
            'Saving_Goals'
        );

        savingGoals.value = savingGoals.value.map((g) => (g.id === id ? updatedGoal : g));
        if (db.savingGoals) {
            await db.savingGoals.put(updatedGoal).catch(() => {});
        }
    }
    async function deleteSavingGoal(id: string): Promise<void> {
        await deleteSheetRowById(SPREADSHEET_ID, id, 'Saving_Goals');
        savingGoals.value = savingGoals.value.filter((g) => g.id !== id);
        if (db.savingGoals) {
            await db.savingGoals.delete(id).catch(() => {});
        }
    }
    async function fetchEurIdrRate(force = false): Promise<number> {
        const lastSync = Number(localStorage.getItem(EUR_IDR_TIME_KEY)) || 0;
        const oneHourMs = 60 * 60 * 1000;

        if (!force && Date.now() - lastSync < oneHourMs && eurToIdrRate.value > 0) {
            return eurToIdrRate.value;
        }

        try {
            const res = await fetch('https://api.frankfurter.dev/v1/latest?from=EUR&to=IDR');
            if (!res.ok) throw new Error(`HTTP ${res.status}`);

            const json = (await res.json()) as { rates?: { IDR?: number } };
            const liveRate = Number(json.rates?.IDR) || 0;

            if (liveRate > 10_000 && liveRate < 50_000) {
                eurToIdrRate.value = Math.round(liveRate);
                localStorage.setItem(EUR_IDR_RATE_KEY, String(eurToIdrRate.value));
                localStorage.setItem(EUR_IDR_TIME_KEY, String(Date.now()));
            }
            return eurToIdrRate.value;
        } catch (err) {
            console.warn('[EUR/IDR Sync] Using cached fallback rate:', err);
            return eurToIdrRate.value;
        }
    }

    async function loadLocalFinanceData(): Promise<void> {
        try {
            if (!db.propertyFinances) return;
            const [pFin, persFin, sFin, pSav, gold, rec, goals, sbn, mReadings] = await Promise.all(
                [
                    db.propertyFinances.toArray(),
                    db.personalFinances.toArray(),
                    db.sharedFinances.toArray(),
                    db.personalSavings ? db.personalSavings.toArray() : Promise.resolve([]),
                    db.goldAssets.toArray(),
                    db.recurringTemplates.toArray(),
                    db.savingGoals ? db.savingGoals.toArray() : Promise.resolve([]),
                    db.sbnInvestments ? db.sbnInvestments.toArray() : Promise.resolve([]),
                    db.meterReadings ? db.meterReadings.toArray() : Promise.resolve([]),
                ]
            );

            sheetPropertyFinances.value = pFin;
            personalFinances.value = persFin;
            personalSavings.value = pSav;
            sharedFinances.value = sFin;
            goldAssets.value = gold;
            recurringTemplates.value = rec;
            savingGoals.value = goals;
            sbnInvestments.value = sbn;
            meterReadings.value = mReadings;
        } catch (err) {
            console.error('Failed to load local finance storage:', err);
        }
    }
    async function clearLocalFinanceData(): Promise<void> {
        await db.transaction(
            'rw',
            [
                db.propertyFinances,
                db.personalFinances,
                db.sharedFinances,
                db.personalSavings,
                db.goldAssets,
                db.recurringTemplates,
                db.savingGoals,
                db.sbnInvestments,
                db.meterReadings,
            ],
            async () => {
                await Promise.all([
                    db.propertyFinances.clear(),
                    db.personalFinances.clear(),
                    db.sharedFinances.clear(),
                    db.personalSavings.clear(),
                    db.goldAssets.clear(),
                    db.recurringTemplates.clear(),
                    db.savingGoals.clear(),
                    db.sbnInvestments.clear(),
                    db.meterReadings.clear(),
                ]);
            }
        );

        properties.value = [];
        sheetPropertyFinances.value = [];
        personalFinances.value = [];
        personalSavings.value = [];
        sharedFinances.value = [];
        goldAssets.value = [];
        recurringTemplates.value = [];
        savingGoals.value = [];
        sbnInvestments.value = [];
        meterReadings.value = [];
    }
    async function fetchFinancialData(
        options: { shouldCommit?: () => boolean } = {}
    ): Promise<void> {
        isLoading.value = true;
        error.value = null;

        try {
            await Promise.all([
                sheetPropertyFinances.value.length === 0
                    ? loadLocalFinanceData()
                    : Promise.resolve(),
                bookingStore.bookings.length === 0
                    ? bookingStore.loadBookings()
                    : Promise.resolve(),
            ]);

            const rangeEntries = Object.entries(FINANCE_SHEET_RANGES) as Array<
                [FinanceSheetKey, string]
            >;

            const [, , batchResults] = await Promise.all([
                fetchLiveGoldPrice(),
                fetchEurIdrRate(),
                batchFetchSheetRows(
                    SPREADSHEET_ID,
                    rangeEntries.map(([, range]) => range)
                ),
            ]);

            const sheets = {} as Record<FinanceSheetKey, (string | number)[][]>;
            for (let i = 0; i < rangeEntries.length; i++) {
                const entry = rangeEntries[i];
                if (entry) {
                    sheets[entry[0]] = batchResults[i] || [];
                }
            }

            if (options.shouldCommit && !options.shouldCommit()) {
                return;
            }

            if (sheets.properties.length) {
                properties.value = sheets.properties
                    .filter((r) => r[0] && String(r[0]).trim())
                    .map((r): FinanceProperty => ({
                        id: String(r[0]),
                        name: String(r[1] || ''),
                        address: String(r[2] || ''),
                    }));
            }

            const existingPropTimestamps = new Map(
                sheetPropertyFinances.value.map((i) => [i.id, i.createdAt])
            );
            const existingPersTimestamps = new Map(
                personalFinances.value.map((i) => [i.id, i.createdAt])
            );
            const existingSharedTimestamps = new Map(
                sharedFinances.value.map((i) => [i.id, i.createdAt])
            );

            const parsedPropFinances = sheets.propertyFinances
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): PropertyFinance => {
                    const id = String(r[0]).trim();
                    const rawType = String(r[2] || '')
                        .trim()
                        .toLowerCase();
                    const type: PropertyFinance['type'] =
                        rawType === 'income' ? 'income' : 'expense';

                    const rawAmount = String(r[4] ?? '').replace(/[^0-9.-]+/g, '');
                    const amount = Number(rawAmount) || 0;
                    const notes = String(r[6] || '').trim();

                    return {
                        id,
                        propertyId: String(r[1] || '').trim(),
                        bookingId: extractBookingIdFromNotes(notes),
                        type,
                        category: String(r[3] || '').trim(),
                        amount,
                        date: normalizeDate(r[5]),
                        notes,
                        targetAccount: pickOptionalAllowed(r[7], VALID_TRANSFER_TARGETS),
                        createdAt: existingPropTimestamps.get(id),
                    };
                });

            const parsedPersonal = sheets.personalTransactions
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): PersonalFinance => {
                    const id = String(r[0]);
                    return {
                        id,
                        owner: pickAllowed(r[1], VALID_PERSONAL_OWNERS, 'Danh Nguyen'),
                        type: pickAllowed(r[2], VALID_TRANSACTION_TYPES, 'expense'),
                        category: String(r[3] || ''),
                        amount: Number(String(r[4] ?? '').replace(/[^0-9.-]+/g, '')) || 0,
                        date: normalizeDate(r[5]),
                        notes: String(r[6] || ''),
                        savingsInstitution: String(r[7] || ''),
                        goldWeightGrams: Number(r[8]) || undefined,
                        createdAt: existingPersTimestamps.get(id),
                    };
                });

            const parsedShared = sheets.sharedTransactions
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): SharedFinance => {
                    const id = String(r[0]);
                    return {
                        id,
                        type: pickAllowed(r[1], VALID_TRANSACTION_TYPES, 'expense'),
                        category: String(r[2] || ''),
                        amount: Number(String(r[3] ?? '').replace(/[^0-9.-]+/g, '')) || 0,
                        date: normalizeDate(r[4]),
                        notes: String(r[5] || ''),
                        createdAt: existingSharedTimestamps.get(id),
                    };
                });

            const parsedGold = sheets.goldAssets
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): GoldAsset => ({
                    id: String(r[0]),
                    owner: pickAllowed(r[1], VALID_ACCOUNT_OWNERS, 'Danh Nguyen'),
                    type: pickAllowed(r[2], VALID_GOLD_TYPES, 'Antam'),
                    weightGrams: Number(r[3]) || 0,
                    buyPriceTotal: Number(r[4]) || 0,
                    purchaseDate: normalizeDate(r[5]),
                    certificateNumber: String(r[6] || ''),
                }));

            const parsedRecurring = sheets.recurringTemplates
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): RecurringTemplate => ({
                    id: String(r[0]),
                    targetLedger: pickAllowed(r[1], VALID_RECURRENCE_LEDGERS, 'Shared'),
                    owner: pickOptionalAllowed(r[2], VALID_PERSONAL_OWNERS),
                    propertyId: String(r[3] || '') || undefined,
                    type: pickAllowed(r[4], VALID_TRANSACTION_TYPES, 'fixed_cost'),
                    category: String(r[5] || ''),
                    amount: Number(r[6]) || 0,
                    dueDayOfMonth: Number(r[7]) || 1,
                    frequency: pickAllowed(r[8], VALID_RECURRENCE_FREQUENCIES, 'monthly'),
                    active: String(r[9]).toUpperCase() === 'TRUE',
                    notes: String(r[10] || '').trim(),
                    dueMonthOfYear: r[11] ? Number(r[11]) : undefined,
                }));

            const parsedGoals: SavingGoal[] = sheets.savingGoals
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): SavingGoal => ({
                    id: String(r[0]),
                    name: String(r[1] || ''),
                    owner: pickAllowed(r[2], VALID_ACCOUNT_OWNERS, 'Shared'),
                    targetAmount: Number(r[3]) || 0,
                    priority: Number(r[4]) || 1,
                    deadline: r[5] ? normalizeDate(r[5]) : undefined,
                    notes: String(r[6] || '').trim(),
                }));

            const parsedSbn: SbnInvestment[] = sheets.sbnInvestments
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): SbnInvestment => ({
                    id: String(r[0]).trim(),
                    series: pickAllowed(r[1], VALID_SBN_SERIES, 'SR022-T3'),
                    owner: pickAllowed(r[2], VALID_ACCOUNT_OWNERS, 'Shared'),
                    principalAmount: Number(String(r[3] || '').replace(/[^0-9]/g, '')) || 0,
                    couponRatePct: Number(r[4]) || 6.45,
                    taxRatePct: Number(r[5]) || 10,
                    issueDate: normalizeDate(r[6]),
                    maturityDate: normalizeDate(r[7]),
                    payoutDayOfMonth: Number(r[8]) || 10,
                    active:
                        String(r[9] ?? '')
                            .trim()
                            .toUpperCase() === 'TRUE',
                    notes: String(r[10] || '').trim(),
                }));

            const parsedSavings: PersonalSavings[] = sheets.personalSavings
                .filter((r) => r[0] && String(r[0]).trim())
                .map((r): PersonalSavings => {
                    const rawCurrency = String(r[7] || '')
                        .trim()
                        .toUpperCase();
                    const currency: SavingsCurrency = rawCurrency === 'EUR' ? 'EUR' : 'IDR';

                    return {
                        id: String(r[0]).trim(),
                        owner: pickAllowed(r[1], VALID_ACCOUNT_OWNERS, 'Danh Nguyen'),
                        institution: String(r[2] || '').trim(),
                        accountNumber: String(r[3] || '').trim() || undefined,
                        balance: Number(String(r[4] ?? '').replace(/[^0-9.-]+/g, '')) || 0,
                        updatedAt: normalizeDate(r[5]),
                        notes: String(r[6] || '').trim() || undefined,
                        currency,
                    };
                });

            const parsedMeterReadings: MeterReading[] = [];
            for (let i = 0; i < sheets.meterReadings.length; i++) {
                const r = sheets.meterReadings[i];
                if (!r || !r[0] || !r[1]) continue;

                const { timestamp, date } = parseMeterTimestamp(r[0]);
                const propertyId = String(r[1]).trim();
                if (!date || !propertyId) continue;

                const rawType = String(r[2] || '')
                    .trim()
                    .toLowerCase();
                const type: MeterReadingType = rawType === 'water' ? 'Water' : 'PLN';
                const reading = parseDecimalValue(r[3]);
                const notes = String(r[4] || '').trim() || undefined;

                parsedMeterReadings.push({
                    id: `meter-${propertyId}-${type}-${timestamp}-${i}`,
                    timestamp,
                    date,
                    propertyId,
                    type,
                    reading,
                    notes,
                });
            }

            personalSavings.value = parsedSavings;
            sbnInvestments.value = parsedSbn;
            sheetPropertyFinances.value = parsedPropFinances;
            personalFinances.value = parsedPersonal;
            sharedFinances.value = parsedShared;
            goldAssets.value = parsedGold;
            recurringTemplates.value = parsedRecurring;
            savingGoals.value = parsedGoals;
            meterReadings.value = parsedMeterReadings;

            db.transaction(
                'rw',
                [
                    db.propertyFinances,
                    db.personalFinances,
                    db.personalSavings,
                    db.sharedFinances,
                    db.goldAssets,
                    db.recurringTemplates,
                    db.savingGoals,
                    db.sbnInvestments,
                    db.meterReadings,
                ],
                async () => {
                    const operations: Promise<unknown>[] = [];
                    if (parsedPropFinances.length)
                        operations.push(
                            db.propertyFinances
                                .clear()
                                .then(() => db.propertyFinances.bulkPut(parsedPropFinances))
                        );
                    if (parsedPersonal.length)
                        operations.push(
                            db.personalFinances
                                .clear()
                                .then(() => db.personalFinances.bulkPut(parsedPersonal))
                        );
                    if (parsedSavings.length)
                        operations.push(
                            db.personalSavings
                                .clear()
                                .then(() => db.personalSavings.bulkPut(parsedSavings))
                        );
                    if (parsedShared.length)
                        operations.push(
                            db.sharedFinances
                                .clear()
                                .then(() => db.sharedFinances.bulkPut(parsedShared))
                        );
                    if (parsedGold.length)
                        operations.push(
                            db.goldAssets.clear().then(() => db.goldAssets.bulkPut(parsedGold))
                        );
                    if (parsedRecurring.length)
                        operations.push(
                            db.recurringTemplates
                                .clear()
                                .then(() => db.recurringTemplates.bulkPut(parsedRecurring))
                        );
                    if (parsedGoals.length)
                        operations.push(
                            db.savingGoals.clear().then(() => db.savingGoals.bulkPut(parsedGoals))
                        );
                    if (parsedSbn.length)
                        operations.push(
                            db.sbnInvestments
                                .clear()
                                .then(() => db.sbnInvestments.bulkPut(parsedSbn))
                        );
                    if (parsedMeterReadings.length)
                        operations.push(
                            db.meterReadings
                                .clear()
                                .then(() => db.meterReadings.bulkPut(parsedMeterReadings))
                        );
                    await Promise.all(operations);
                }
            ).catch((err) => console.warn('Dexie background sync warning:', err));
        } catch (err: unknown) {
            error.value = err instanceof Error ? err.message : 'Sheet sync failed';
            throw err;
        } finally {
            isLoading.value = false;
        }
    }

    return {
        properties,
        sheetPropertyFinances,
        personalFinances,
        personalSavings,
        sharedFinances,
        transfers,
        meterReadings,
        selectedMonth,
        previousMonth,
        isLoading,
        error,

        unifiedPropertyFinances: propertyDomain.unifiedPropertyFinances,
        filteredPropertyFinances: propertyDomain.filteredPropertyFinances,
        getPropertyFinancialMetrics: propertyDomain.getPropertyFinancialMetrics,
        getAnnualRevenueAfterDraws: propertyDomain.getAnnualRevenueAfterDraws,
        addPropertyTransaction: propertyDomain.addPropertyTransaction,
        updatePropertyTransaction: propertyDomain.updatePropertyTransaction,
        deletePropertyTransaction,
        persistDexieBookingsToRemoteSheet: propertyDomain.persistDexieBookingsToRemoteSheet,

        filteredPersonalFinances: personalDomain.filteredPersonalFinances,
        filteredSharedFinances: personalDomain.filteredSharedFinances,
        dynamicSavingsTransactions: personalDomain.dynamicSavingsTransactions,
        dynamicSavingsAccounts: personalDomain.dynamicSavingsAccounts,
        dynamicTotalSavings: personalDomain.dynamicTotalSavings,
        getOwnerFinancialMetrics: personalDomain.getOwnerFinancialMetrics,
        addPersonalTransaction: personalDomain.addPersonalTransaction,
        addSharedTransaction: personalDomain.addSharedTransaction,
        updatePersonalTransaction: personalDomain.updatePersonalTransaction,
        updateSharedTransaction: personalDomain.updateSharedTransaction,
        deletePersonalTransaction: personalDomain.deletePersonalTransaction,
        deleteSharedTransaction: personalDomain.deleteSharedTransaction,
        recordPeerLoan: personalDomain.recordPeerLoan,
        remainingNetByOwner: personalDomain.remainingNetByOwner,
        totalRemainingNet: personalDomain.totalRemainingNet,
        getOwnerRemainingNet: personalDomain.getOwnerRemainingNet,

        filteredTransfers,
        totalOwnerDraws,
        recordOwnerTransfer,

        sbnInvestments,
        sbnTotalPrincipal,
        sbnMonthlyGrossYield,
        sbnMonthlyNetYield,
        sbnTotalCollectedYield,
        sbnAccountAllocation,

        goldAssets,
        totalGoldGrams,
        totalGoldCostBasis,
        estimatedGoldMarketValue,
        goldUnrealizedPnL,
        goldPnLPct,
        portfolioSummary,
        addGoldPurchase,
        updateGoldAsset,
        deleteGoldAsset,
        goldBrandAllocation,
        goldAccountAllocation,
        goldBuybackRates,
        goldBuybackTables,
        currentGoldPricePerGram,
        isFetchingGoldPrice,
        fetchLiveGoldPrice,
        setGoldPricePerGram,

        savingGoals,
        addSavingGoal,
        updateSavingGoal,
        deleteSavingGoal,
        dynamicAllocatedGoals,
        eurToIdrRate,
        fetchEurIdrRate,

        recurringTemplates,
        monthlyProjectedRecurring,
        pendingRecurringIncome: computed<number>(() => recurringMetrics.value.pendingIncome),
        pendingRecurringExpenses: computed<number>(() => recurringMetrics.value.pendingExpense),
        netProjectedRecurringSpread: computed<number>(() => recurringMetrics.value.spread),
        settleRecurringItem,

        monthlyProjectedIncome: computed<ProjectedRecurringItem[]>(
            () => recurringMetrics.value.incomeList
        ),
        monthlyProjectedExpenses: computed<ProjectedRecurringItem[]>(
            () => recurringMetrics.value.expenseList
        ),

        loadLocalFinanceData,
        clearLocalFinanceData,
        fetchFinancialData,
    };
});
