<script setup lang="ts">
import { onMounted, ref } from 'vue';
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
    nonScalingStroke: true,
    strokeWidth: 1.5,
});
const { syncAllData } = useAppAutoSync();
const { saveBookingWithPayoutCheck } = useBookingSync();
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

const isSavingBooking = ref<boolean>(false);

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

async function handleSaveBooking(payload: Omit<Booking, 'id' | 'createdAt'>): Promise<void> {
    if (isSavingBooking.value) return;
    isSavingBooking.value = true;
    try {
        const outcome = await saveBookingWithPayoutCheck(payload, bookingToEdit.value);
        if (outcome === 'saved' || outcome === 'transfer_opened') {
            modalStore.closeBookingModal();
        }
    } finally {
        isSavingBooking.value = false;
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
            v-model="isBookingModalOpen"
            :booking-to-edit="bookingToEdit"
            :check-in-date="initialCheckInDate"
            :current-property="currentProperty"
            :saving="isSavingBooking"
            @close="modalStore.closeBookingModal"
            @save="handleSaveBooking" />
        <PropertyModal
            v-model="isPropertyModalOpen"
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
