// vue-i18n setup: Composition API mode (legacy: false), so components use
// useI18n() inside <script setup>. main.ts installs it; App.vue switches the
// locale and saves the choice; tests create their own instance.
import { createI18n } from 'vue-i18n';
import en from './locales/en';
import ru from './locales/ru';

export type Locale = 'en' | 'ru';

const LOCALE_KEY = 'minicloud.panel.locale';

export function savedLocale(): Locale {
  return localStorage.getItem(LOCALE_KEY) === 'ru' ? 'ru' : 'en';
}

export function saveLocale(locale: Locale): void {
  localStorage.setItem(LOCALE_KEY, locale);
}

export function createAppI18n(locale: Locale = savedLocale()) {
  return createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { en, ru } });
}
