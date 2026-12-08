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

import AppSidebar from '@/components/AppSidebar.vue';
import BookingModal from '@/features/bookings/BookingModal.vue';
import PropertyModal from '@/features/properties/PropertyModal.vue';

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
} = storeToRefs(modalStore);
const propertyStore = usePropertyStore();
const stagingStore = useStagingStore();

const handleSaveBooking = async (payload: Omit<Booking, 'id' | 'createdAt'>): Promise<void> => {
    const success = await saveBooking(payload, bookingToEdit.value);
    if (success) {
        modalStore.closeBookingModal();
    }
};
const handleSaveProperty = async (propertyData: Property): Promise<void> => {
    await propertyStore.saveProperty(propertyData);
    modalStore.closePropertyModal();
};

onMounted(async () => {
    await Promise.all([
        bookingStore.loadBookings(),
        financeStore.loadLocalFinanceData(),
        propertyStore.loadProperties(),
        stagingStore.loadLocalStagingData(),
    ]);

    if (refreshAuthStatus() || isAuthenticated.value) {
        syncAllData({ force: false, silent: true });
    }
});
</script>

<template>
    <div class="flex h-screen w-screen overflow-hidden">
        <AppSidebar class="shrink-0" />

        <main class="flex min-h-0 min-w-0 flex-1 flex-col">
            <!-- Scrollable views: h-full overflow-y-auto to the root element -->
            <!-- Fixed views: h-full overflow-hidden flex flex-col to lock the page -->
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

        <ToastContainer />
    </div>
</template>
