<template>
  <div class="mx-auto w-full max-w-lg" :class="dark ? 'text-gray-100' : 'text-slate-900'">
    <button
      ref="toggleButton"
      type="button"
      class="mx-auto block min-h-11 rounded px-2 text-sm font-medium underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2"
      :class="dark ? 'text-teal-300' : 'text-teal-800'"
      :aria-expanded="open"
      aria-controls="feedback-panel"
      @click="toggleForm"
    >
      {{ t('feedback.open') }}
    </button>

    <div id="feedback-panel" v-show="open" class="mx-1 mt-3 border-t pt-4 pb-2" :class="dark ? 'border-gray-600' : 'border-slate-200'">
      <form aria-labelledby="feedback-title" novalidate class="grid gap-4" @submit.prevent="submit">
        <div>
          <h2 id="feedback-title" class="text-lg font-semibold">{{ t('feedback.title') }}</h2>
          <p id="feedback-privacy" class="mt-1 text-sm" :class="dark ? 'text-gray-300' : 'text-slate-600'">
            {{ t('feedback.privacy') }}
          </p>
        </div>

        <div class="grid gap-1">
          <label for="feedback-message" class="text-sm font-medium">{{ t('feedback.message') }}</label>
          <textarea
            id="feedback-message"
            ref="messageInput"
            v-model="message"
            :class="fieldClasses"
            required
            rows="4"
            :maxlength="messageLimit"
            :readonly="sending"
            :aria-invalid="invalidField === 'message' || undefined"
            :aria-describedby="invalidField === 'message' ? 'feedback-privacy feedback-error' : 'feedback-privacy'"
            @input="clearFieldError('message')"
          ></textarea>
        </div>

        <div class="grid gap-1">
          <label for="feedback-email" class="text-sm font-medium">{{ t('feedback.email') }}</label>
          <input
            id="feedback-email"
            ref="emailInput"
            v-model="replyEmail"
            :class="fieldClasses"
            type="email"
            autocomplete="email"
            :maxlength="emailLimit"
            :readonly="sending"
            :aria-invalid="invalidField === 'email' || undefined"
            :aria-describedby="invalidField === 'email' ? 'feedback-error' : undefined"
            @input="clearFieldError('email')"
          />
        </div>

        <div>
          <button
            type="submit"
            :aria-disabled="sending || undefined"
            class="feedback-submit min-h-11 rounded-md bg-teal-700 px-4 text-sm font-semibold text-white hover:bg-teal-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 aria-disabled:cursor-wait aria-disabled:opacity-70"
          >
            {{ t(retry ? 'feedback.retry' : 'feedback.send') }}
          </button>
        </div>
      </form>

      <p id="feedback-error" role="alert" :class="error ? ['mt-3 text-sm', dark ? 'text-red-300' : 'text-red-800'] : 'sr-only'">
        {{ error ? t(error) : '' }}
      </p>
      <p role="status" :class="status ? ['mt-3 text-sm', dark ? 'text-teal-300' : 'text-teal-800'] : 'sr-only'">
        {{ status ? t(status) : '' }}
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';

const props = defineProps<{ dark: boolean }>();
const { t } = useI18n();
const messageLimit = 2000;
const emailLimit = 254;
const open = ref(false);
const sending = ref(false);
const retry = ref(false);
const message = ref('');
const replyEmail = ref('');
const error = ref('');
const status = ref('');
const invalidField = ref<'message' | 'email'>();
const toggleButton = ref<HTMLButtonElement>();
const messageInput = ref<HTMLTextAreaElement>();
const emailInput = ref<HTMLInputElement>();
let attempt: { submissionId: string; message: string; replyEmail?: string } | undefined;

const fieldClasses = computed(() => [
  'w-full min-w-0 rounded-md border px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-offset-2',
  props.dark ? 'border-gray-500 bg-gray-900 focus-visible:outline-teal-300' : 'border-slate-500 bg-white focus-visible:outline-teal-700',
]);

async function toggleForm() {
  open.value = !open.value;
  await nextTick();
  if (open.value) messageInput.value?.focus();
  else toggleButton.value?.focus();
}

function clearFieldError(field: 'message' | 'email') {
  status.value = '';
  if (invalidField.value === field) {
    invalidField.value = undefined;
    error.value = '';
  }
}

async function submit() {
  if (sending.value) return;

  const text = message.value.trim();
  const email = replyEmail.value.trim() || undefined;
  status.value = '';
  error.value = '';
  invalidField.value = undefined;

  if (!text || message.value.length > messageLimit) {
    error.value = 'feedback.message_error';
    invalidField.value = 'message';
    await nextTick();
    messageInput.value?.focus();
    return;
  }
  if (email && (email.length > emailLimit || emailInput.value?.validity.typeMismatch)) {
    error.value = 'feedback.email_error';
    invalidField.value = 'email';
    await nextTick();
    emailInput.value?.focus();
    return;
  }

  sending.value = true;
  status.value = 'feedback.sending';
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15000);
  try {
    if (!attempt || attempt.message !== text || attempt.replyEmail !== email) {
      attempt = { submissionId: crypto.randomUUID(), message: text, replyEmail: email };
    }
    const response = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(attempt),
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (response.status === 204) {
      message.value = '';
      replyEmail.value = '';
      attempt = undefined;
      retry.value = false;
      status.value = 'feedback.saved';
      return;
    }
    if (response.status === 409) attempt = undefined;
    error.value = response.status === 429 ? 'feedback.limit' : 'feedback.failed';
  } catch {
    error.value = 'feedback.failed';
  } finally {
    window.clearTimeout(timeout);
    sending.value = false;
    if (error.value) {
      status.value = '';
      retry.value = true;
    }
  }
}
</script>

<style scoped>
/* The legacy unlayered rule `button { background-color: var(--hover-bg) }` in
   src/style.css outranks Tailwind's cascade-layered utilities, which left this
   button near-invisible (white text on pale slate) in light mode. Scoped
   component CSS is also unlayered, so re-assert the utility colors here. */
.feedback-submit {
  background-color: var(--color-teal-700);
}
.feedback-submit:hover {
  background-color: var(--color-teal-800);
}
</style>
