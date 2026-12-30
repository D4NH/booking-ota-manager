import { computed, toValue, type Component, type ComputedRef, type MaybeRefOrGetter } from 'vue';
import { LineDotLeftHorizontal, Minus, Plus, TrendingDown, TrendingUp } from '@lucide/vue';
import { formatIDR } from '@/utils/money';

export interface GrowthState {
    icon: Component;
    className: string;
    formattedPct: string;
}

export interface UseGrowthIndicatorOptions {
    invert?: MaybeRefOrGetter<boolean>;
    invertArrows?: MaybeRefOrGetter<boolean>;
    isRevenue?: MaybeRefOrGetter<boolean>;
}

export interface UseGrowthIndicatorReturn {
    growthState: ComputedRef<GrowthState>;
    growthIcon: ComputedRef<Component>;
    growthClass: ComputedRef<string>;
    formattedPct: ComputedRef<string>;
}

export function useGrowthIndicator(
    pctSource: MaybeRefOrGetter<number | null | undefined>,
    options: UseGrowthIndicatorOptions = {}
): UseGrowthIndicatorReturn {
    const growthState = computed<GrowthState>(() => {
        const pct = toValue(pctSource);

        if (pct === null || pct === undefined || pct === 0) {
            return {
                icon: LineDotLeftHorizontal,
                className: 'text-zinc-400',
                formattedPct: '0',
            };
        }

        const isPositive = pct > 0;
        const isInverted = Boolean(toValue(options.invert));
        const isArrowInverted = Boolean(toValue(options.invertArrows));
        const isRevenue = Boolean(toValue(options.isRevenue));

        const isGood = isInverted ? !isPositive : isPositive;
        const isArrowUp = isArrowInverted ? !isGood : isGood;

        const arrows = isArrowUp ? TrendingUp : TrendingDown;
        const operators = isPositive ? Plus : Minus;

        return {
            icon: isRevenue ? operators : arrows,
            className: isGood ? 'text-emerald-400' : 'text-rose-400',
            formattedPct: isRevenue ? formatIDR(pct) : `${Math.abs(pct)}%`,
        };
    });

    return {
        growthState,
        growthIcon: computed<Component>(() => growthState.value.icon),
        growthClass: computed<string>(() => growthState.value.className),
        formattedPct: computed<string>(() => growthState.value.formattedPct),
    };
}
