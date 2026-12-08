import './assets/styles/main.css';

import { createApp } from 'vue';
import { createHead } from '@unhead/vue/client';
import { createPinia } from 'pinia';
import { createToastflow } from 'vue-toastflow';

import App from './App.vue';
import router from './router';

const app = createApp(App);
const head = createHead();

app.use(createPinia());
app.use(router);
app.use(head);

app.use(
    createToastflow({
        closeButton: false,
        closeOnClick: true,
        duration: 2500,
    })
);

await router.isReady();
app.mount('#app');
