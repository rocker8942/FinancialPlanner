<template>
  <div class="life-events-form">
    <div v-if="modelValue.length > 0" class="events-list">
      <div v-for="event in sortedEvents" :key="event.id" class="event-card">
        <!-- Row 1: type toggle + label -->
        <div class="event-top">
          <button
            type="button"
            class="type-btn"
            :class="event.type"
            @click="toggleType(event.id)"
            :title="event.type === 'income' ? $t('form.life_events.income_title') : $t('form.life_events.expense_title')"
          >
            {{ event.type === 'income' ? '+' : '−' }}
          </button>
          <input
            class="label-input"
            type="text"
            :placeholder="$t('form.life_events.event_placeholder')"
            :value="event.label"
            @input="updateField(event.id, 'label', ($event.target as HTMLInputElement).value)"
          />
        </div>
        <!-- Row 2: age + amount + delete -->
        <div class="event-bottom">
          <FormInputWithButtons
            :field-id="`event-age-${event.id}`"
            :label="$t('form.life_events.age_prefix')"
            :value="event.age"
            :show-validation="false"
            :show-stepper="false"
            @update:value="updateField(event.id, 'age', $event)"
          />
          <FormInputWithButtons
            :field-id="`event-amount-${event.id}`"
            :label="$t('planner.event_amount')"
            :value="event.amount"
            :format-value="value => formatCurrency(value, localeStore.locale, 12)"
            :parse-value="value => parsePlannerNumber(value, 'currency')"
            :show-validation="false"
            :show-stepper="false"
            @update:value="updateField(event.id, 'amount', $event)"
          />
          <button type="button" class="delete-btn" @click="removeEvent(event.id)" title="Remove">×</button>
        </div>
        <small v-if="event.age < currentAge && !draft?.errors.value[`event-age-${event.id}`]" class="historical-note">
          {{ $t('planner.historical_event') }}
        </small>
      </div>
    </div>

    <p v-else class="empty-state">{{ $t('form.life_events.empty') }}</p>

    <button type="button" class="add-btn" @click="addEvent">{{ $t('form.life_events.add_button') }}</button>
  </div>
</template>

<script setup lang="ts">
import { computed, inject } from 'vue';
import FormInputWithButtons from './FormInputWithButtons.vue';
import { formatCurrency } from '../../utils/formatters';
import { parsePlannerNumber, plannerDraftKey } from '../../utils/plannerDraft';
import type { LifeEvent } from '../../utils/models/FinancialTypes';
import { useLocaleStore } from '../../store/locale';

const localeStore = useLocaleStore();
const draft = inject(plannerDraftKey, null);

const props = defineProps<{
  modelValue: LifeEvent[];
  currentAge: number;
  deathAge: number;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: LifeEvent[]];
}>();

const sortedEvents = computed(() =>
  [...props.modelValue].sort((a, b) => a.age - b.age)
);

function clampAge(age: number): number {
  return Math.max(props.currentAge, Math.min(props.deathAge, age));
}

function addEvent(): void {
  const defaultAge = clampAge(props.currentAge + 10);
  const newEvent: LifeEvent = {
    id: crypto.randomUUID(),
    label: '',
    age: defaultAge,
    amount: 0,
    type: 'expense'
  };
  emit('update:modelValue', [...props.modelValue, newEvent]);
}

function removeEvent(id: string): void {
  emit('update:modelValue', props.modelValue.filter(e => e.id !== id));
}

function toggleType(id: string): void {
  emit('update:modelValue', props.modelValue.map(e =>
    e.id === id ? { ...e, type: e.type === 'income' ? 'expense' : 'income' as const } : e
  ));
}

function updateField(id: string, field: keyof LifeEvent, value: any): void {
  emit('update:modelValue', props.modelValue.map(e =>
    e.id === id ? { ...e, [field]: value } : e
  ));
}

</script>

<style scoped>
.life-events-form {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}

.events-list {
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.event-card {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  background: var(--bg-card);
  border: 1px solid var(--border-color);
  border-radius: 0.375rem;
  padding: 0.4rem 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.historical-note {
  padding-inline-start: 1.75rem;
}

.event-top {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  min-width: 0;
}

.event-bottom {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto;
  align-items: start;
  gap: 0.3rem;
  padding-inline-start: 1.75rem;
}

.event-bottom :deep(.form-group) {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}

.event-bottom :deep(label) {
  font-size: 0.75rem;
}

.event-bottom :deep(input) {
  padding-inline: 0.35rem;
}

.type-btn {
  width: 1.25rem;
  height: 1.25rem;
  flex-shrink: 0;
  border: none;
  border-radius: 50%;
  font-size: 0.8rem;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
  transition: background 0.15s;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
}

.type-btn.income  { background: #065f46; color: #6ee7b7; }
.type-btn.income:hover  { background: #047857; }
.type-btn.expense { background: #7f1d1d; color: #fca5a5; }
.type-btn.expense:hover { background: #991b1b; }

.label-input {
  flex: 1;
  min-width: 0;
  background: var(--bg-input);
  border: 1px solid var(--border-input);
  border-radius: 0.25rem;
  color: var(--text-primary);
  padding: 0.3rem 0.4rem;
  font-size: 0.8rem;
}

.label-input::placeholder { color: var(--text-muted); }
.label-input:focus { outline: none; border-color: var(--accent-text); }

.delete-btn {
  margin-top: 1.6rem;
  width: 1.5rem;
  height: 1.5rem;
  flex-shrink: 0;
  background: transparent;
  border: 1px solid var(--border-input);
  border-radius: 0.25rem;
  color: var(--text-secondary);
  font-size: 0.875rem;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  transition: all 0.15s;
}

.delete-btn:hover {
  background: #7f1d1d;
  border-color: #ef4444;
  color: #fca5a5;
}

.empty-state {
  font-size: 0.8rem;
  color: var(--text-muted);
  font-style: italic;
  text-align: center;
  padding: 0.4rem 0;
  margin: 0;
}

.add-btn {
  align-self: flex-start;
  background: var(--bg-card);
  border: 1px dashed var(--border-input);
  color: var(--text-secondary);
  padding: 0.35rem 0.75rem;
  border-radius: 0.375rem;
  font-size: 0.8rem;
  cursor: pointer;
  transition: all 0.15s;
}

.add-btn:hover {
  border-color: var(--accent-text);
  color: var(--accent-text);
  background: var(--hover-bg);
}

@media (max-width: 480px) {
  .event-bottom,
  .historical-note {
    padding-inline-start: 0;
  }
}
</style>
