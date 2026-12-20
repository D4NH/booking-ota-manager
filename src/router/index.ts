import { createRouter, createWebHistory } from 'vue-router';
import HomeView from '../views/DashboardView.vue';

const router = createRouter({
    history: createWebHistory(import.meta.env.BASE_URL),
    routes: [
        {
            path: '/',
            name: 'home',
            component: HomeView,
        },
        {
            path: '/properties',
            name: 'properties',
            component: () => import('@/views/PropertiesView.vue'),
        },
        {
            path: '/properties/:id',
            name: 'property-detail',
            component: () => import('@/views/PropertyDetailView.vue'),
            props: true,
        },
        {
            path: '/calendar',
            name: 'calendar',
            component: () => import('../views/CalendarView.vue'),
        },
        {
            path: '/bookings',
            name: 'bookings',
            component: () => import('../views/BookingsView.vue'),
        },
        {
            path: '/finance',
            component: () => import('@/views/finance/FinanceLayout.vue'),
            children: [
                {
                    path: '',
                    name: 'finance-overview',
                    component: () => import('@/views/finance/FinanceOverviewView.vue'),
                },
                {
                    path: 'property',
                    name: 'finance-property',
                    component: () => import('@/views/finance/PropertyFinanceView.vue'),
                },
                {
                    path: 'personal',
                    name: 'finance-personal',
                    component: () => import('@/views/finance/PersonalFinanceView.vue'),
                },
            ],
        },
        {
            path: '/settings',
            name: 'settings',
            component: () => import('../views/SettingsView.vue'),
        },
        {
            path: '/settings/sync-logs',
            name: 'sync-logs',
            component: () => import('@/views/SyncLogsView.vue'),
        },
    ],
    scrollBehavior() {
        return { top: 0 };
    },
});

export default router;
