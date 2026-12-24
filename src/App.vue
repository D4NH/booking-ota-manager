<script setup lang="ts">
import { onMounted } from 'vue';
import { storeToRefs } from 'pinia';
import { useHead } from '@unhead/vue';
import { setLucideProps } from '@lucide/vue';
import { ToastContainer } from 'vue-toastflow';
import { useAppAutoSync } from '@/composables/useAppAutoSync';
import { useBookingSync } from '@/composables/useBookingSync';
import { useGoogleSheets } from '@/composables/useGoogleSheets';
import { useBookingStore } from '@/stores/useBookingStore';
import { useFinanceStore } from '@/stores/useFinanceStore';
import { useModalStore } from '@/stores/useModalStore';
import { usePropertyStore } from '@/stores/usePropertyStore';
import { useStagingStore } from '@/stores/useStagingStore';
import type { Booking } from '@/types/booking';
import type { Property } from '@/types/property';
import { getCurrentDate } from '@/utils/date';
import { calculateOwnerPayout, hasOwnerPayoutForBooking } from '@/utils/finance';

import AppSidebar from '@/components/AppSidebar.vue';
import BookingModal from '@/features/bookings/BookingModal.vue';
import PropertyModal from '@/features/properties/PropertyModal.vue';
import PropertyTransferModal from '@/features/finance/PropertyTransferModal.vue';

useHead({
    title: 'Mai House - Booking OTA Manager',
    meta: [
        {
            name: 'viewport',
            content: 'width=device-width, initial-scale=1.0',
        },
    ],
});
setLucideProps({
    size: 14,
});
const { syncAllData } = useAppAutoSync();
const { saveBooking } = useBookingSync();
const bookingStore = useBookingStore();
const financeStore = useFinanceStore();
const { isAuthenticated, refreshAuthStatus } = useGoogleSheets();
const modalStore = useModalStore();
const {
    isBookingModalOpen,
    bookingToEdit,
    currentProperty,
    isPropertyModalOpen,
    propertyToEdit,
    initialCheckInDate,
    isTransferModalOpen,
    transferPrefill,
    transferBookingToComplete,
} = storeToRefs(modalStore);
const propertyStore = usePropertyStore();
const stagingStore = useStagingStore();

onMounted(async () => {
    await Promise.all([
        propertyStore.loadProperties(),
        financeStore.loadLocalFinanceData(),
        stagingStore.loadLocalStagingData(),
    ]);
    await bookingStore.loadBookings();

    if (refreshAuthStatus() || isAuthenticated.value) {
        syncAllData({ force: false, silent: true });
    }
});

function hasNonStatusBookingChanges(
    prev: Booking,
    next: Omit<Booking, 'id' | 'createdAt'>
): boolean {
    return (
        prev.propertyId !== next.propertyId ||
        prev.bookingId !== next.bookingId ||
        prev.guestName !== next.guestName ||
        prev.checkIn !== next.checkIn ||
        prev.checkOut !== next.checkOut ||
        Number(prev.payout) !== Number(next.payout) ||
        prev.listing !== next.listing ||
        (prev.notes || '') !== (next.notes || '')
    );
}
async function handleSaveBooking(payload: Omit<Booking, 'id' | 'createdAt'>): Promise<void> {
    const previous = bookingToEdit.value;
    const ownerAmount = payload.ownerPayout ?? calculateOwnerPayout(payload.payout);
    const shouldPromptTransfer =
        payload.status === 'Completed' &&
        payload.listing !== 'Unavailable' &&
        previous?.status !== 'Completed' &&
        ownerAmount > 0 &&
        !hasOwnerPayoutForBooking(financeStore.sheetPropertyFinances, payload.bookingId);

    if (shouldPromptTransfer) {
        let targetBooking: Booking | null = previous;

        if (!previous || hasNonStatusBookingChanges(previous, payload)) {
            const holdStatus: Booking['status'] =
                previous && previous.status !== 'Completed'
                    ? previous.status
                    : 'Waiting for payout';
            const saved = await saveBooking({ ...payload, status: holdStatus }, previous);
            if (!saved) return;

            targetBooking =
                bookingStore.bookings.find(
                    (b) =>
                        (previous?.id && b.id === previous.id) ||
                        (b.bookingId === payload.bookingId && b.propertyId === payload.propertyId)
                ) ?? previous;
        }

        modalStore.closeBookingModal();
        modalStore.openTransferModal(
            {
                sourcePropertyId: payload.propertyId,
                targetAccount: 'Split',
                amount: ownerAmount,
                date: getCurrentDate(),
                notes: payload.bookingId,
            },
            targetBooking
        );
        return;
    }

    const success = await saveBooking(payload, previous);
    if (success) {
        modalStore.closeBookingModal();
    }
}
async function handleSaveProperty(propertyData: Property): Promise<void> {
    await propertyStore.saveProperty(propertyData);
    modalStore.closePropertyModal();
}
</script>

<template>
    <div class="flex h-screen w-screen overflow-hidden">
        <AppSidebar class="shrink-0" />

        <main class="flex min-h-0 min-w-0 flex-1 flex-col">
            <RouterView />
        </main>

        <BookingModal
            v-if="isBookingModalOpen"
            :booking-to-edit="bookingToEdit"
            :check-in-date="initialCheckInDate"
            :current-property="currentProperty"
            @close="modalStore.closeBookingModal"
            @save="handleSaveBooking" />
        <PropertyModal
            v-if="isPropertyModalOpen"
            :property-to-edit="propertyToEdit"
            @close="modalStore.closePropertyModal"
            @save="handleSaveProperty" />
        <PropertyTransferModal
            v-model="isTransferModalOpen"
            :initial-transfer="transferPrefill"
            :booking-to-complete="transferBookingToComplete"
            @closed="modalStore.closeTransferModal" />

        <ToastContainer />
    </div>
</template>
