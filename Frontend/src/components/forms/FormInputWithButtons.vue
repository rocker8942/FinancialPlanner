<template>
  <div class="form-group">
    <label v-if="label" :for="fieldId">{{ label }}</label>
    <div 
      class="input-with-buttons" 
      :class="{ 
        'without-stepper': !showStepper,
        'input-valid': validField,
        'input-invalid': !!fieldError
      }"
    >
      <button 
        v-if="showStepper"
        type="button" 
        class="increment-btn" 
        @mousedown="startContinuousAdjustment(-incrementStep)" 
        @mouseup="stopContinuousAdjustment" 
        @mouseleave="stopContinuousAdjustment" 
        @click="adjustValue(-incrementStep)"
      >
        -
      </button>
      <input 
        :id="fieldId"
        :value="formattedValue"
        @input="handleInput"
        @focus="handleFocus"
        @blur="handleBlur"
        @keydown.enter.prevent="handleEnter"
        type="text" 
        inputmode="decimal"
        :aria-invalid="!!fieldError"
        :aria-describedby="descriptionIds"
        :placeholder="showValue ? placeholder : undefined"
        :required="required"
      />
      <button 
        v-if="showStepper"
        type="button" 
        class="increment-btn" 
        @mousedown="startContinuousAdjustment(incrementStep)" 
        @mouseup="stopContinuousAdjustment" 
        @mouseleave="stopContinuousAdjustment" 
        @click="adjustValue(incrementStep)"
      >
        +
      </button>
      <div v-if="validField && showValidation" class="field-validation-icon valid">
        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path>
        </svg>
      </div>
    </div>
    <small v-if="helpText" :id="`${fieldId}-help`" class="help-text">{{ helpText }}</small>
    <small v-if="fieldError" :id="`${fieldId}-error`" class="validation-error">{{ fieldError }}</small>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, inject, onBeforeUnmount } from 'vue';
import { useI18n } from 'vue-i18n';
import { parsePlannerNumber, plannerDraftKey } from '../../utils/plannerDraft';

interface Props {
  fieldId: string;
  label?: string;
  value: number;
  placeholder?: string;
  helpText?: string;
  errorMessage?: string;
  incrementStep?: number;
  required?: boolean;
  isValid?: boolean;
  isTouched?: boolean;
  showValidation?: boolean;
  showStepper?: boolean;
  showValue?: boolean;
  formatValue?: (value: number) => string;
  parseValue?: (value: string) => number;
}

const props = withDefaults(defineProps<Props>(), {
  incrementStep: 1,
  required: true,
  isValid: true,
  isTouched: false,
  showValidation: true,
  showStepper: true,
  showValue: true,
  formatValue: (value: number) => value.toString(),
  parseValue: (value: string) => parsePlannerNumber(value)
});

const emit = defineEmits<{
  'update:value': [value: number];
  'focus': [fieldId: string, event: FocusEvent];
  'blur': [fieldId: string];
  'enter': [event: KeyboardEvent];
  'adjust': [fieldId: string, adjustment: number];
}>();

const continuousAdjustmentTimer = ref<ReturnType<typeof setTimeout> | null>(null);
const isAdjusting = ref(false);
const isFocused = ref(false);
const localText = ref('');
const edited = ref(false);
const retainText = ref(false);
const draft = inject(plannerDraftKey, null);
const { t } = useI18n();
const fieldError = computed(() => {
  if (draft && !draft.isActive(props.fieldId)) return '';
  if (retainText.value && !Number.isFinite(props.value)) return t('planner.validation.numeric_input');
  const error = draft?.errors.value[props.fieldId];
  if (error) return t(`planner.validation.${error}`);
  return !draft && !props.isValid && props.isTouched ? props.errorMessage : '';
});
const validField = computed(() => props.showValue && !fieldError.value && (draft ? Number.isFinite(props.value) : props.isValid));
const descriptionIds = computed(() => [
  props.helpText ? `${props.fieldId}-help` : '',
  fieldError.value ? `${props.fieldId}-error` : ''
].filter(Boolean).join(' ') || undefined);

const formattedValue = computed(() =>
  isFocused.value || retainText.value ? localText.value : props.showValue ? props.formatValue(props.value) : ''
);

watch(() => props.value, (value) => {
  if (!Number.isFinite(value) || edited.value) return;
  retainText.value = false;
  if (isFocused.value) localText.value = props.formatValue(value);
});

const handleInput = (event: Event) => {
  localText.value = (event.target as HTMLInputElement).value;
  edited.value = true;
  draft?.setPending(props.fieldId, true);
};

const handleFocus = (event: FocusEvent) => {
  isFocused.value = true;
  localText.value = (event.target as HTMLInputElement).value;
  emit('focus', props.fieldId, event);
};

const handleBlur = () => {
  isFocused.value = false;
  if (edited.value) {
    const value = !props.required && !localText.value.trim() ? 0 : props.parseValue(localText.value);
    retainText.value = !Number.isFinite(value);
    emit('update:value', value);
    edited.value = false;
    draft?.setPending(props.fieldId, false);
  }
  emit('blur', props.fieldId);
};

const handleEnter = (event: KeyboardEvent) => {
  (event.target as HTMLInputElement).blur();
  emit('enter', event);
};

const adjustValue = (adjustment: number) => {
  const newValue = Math.max(0, (Number.isFinite(props.value) ? props.value : 0) + adjustment);
  emit('update:value', newValue);
  emit('adjust', props.fieldId, adjustment);
};

const startContinuousAdjustment = (adjustment: number) => {
  if (isAdjusting.value) return;
  
  isAdjusting.value = true;
  continuousAdjustmentTimer.value = setTimeout(() => {
    if (isAdjusting.value) {
      adjustValue(adjustment);
      startContinuousAdjustment(adjustment);
    }
  }, 150);
};

const stopContinuousAdjustment = () => {
  isAdjusting.value = false;
  if (continuousAdjustmentTimer.value) {
    clearTimeout(continuousAdjustmentTimer.value);
    continuousAdjustmentTimer.value = null;
  }
};
onBeforeUnmount(() => {
  stopContinuousAdjustment();
  draft?.setPending(props.fieldId, false);
});
</script>

<style scoped>
.form-group {
  margin-bottom: 1rem;
}

.form-group label {
  display: block;
  margin-bottom: 0.5rem;
  color: var(--accent-text);
  font-weight: 500;
  font-size: 0.875rem;
}

.input-with-buttons {
  display: flex;
  align-items: center;
  gap: 0;
  position: relative;
}

.input-with-buttons input {
  flex: 1;
  padding: 0.625rem 0.75rem;
  padding-left: 0.75rem;
  padding-right: 0.75rem;
  border: 1px solid var(--border-input);
  border-left: none;
  border-right: none;
  background: var(--bg-input);
  color: var(--text-primary);
  font-size: 0.9375rem;
  box-sizing: border-box;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
  outline: none;
  min-width: 0;
  height: 42px;
}

.input-with-buttons input:focus {
  border-color: #6ee7b7;
  box-shadow: 0 0 0 2px rgba(110, 231, 183, 0.2);
  outline: none;
}

.without-stepper input {
  border-inline: 1px solid var(--border-input);
  border-radius: 0.25rem;
}

.input-with-buttons:focus-within .increment-btn {
  border-color: #6ee7b7;
  color: #6ee7b7;
  background: rgba(110, 231, 183, 0.1);
}

.input-with-buttons.input-valid input {
  border-color: #34d399;
}

.input-with-buttons.input-valid .increment-btn {
  border-color: #34d399;
  color: #34d399;
}

.input-with-buttons.input-invalid input {
  border-color: #ef4444;
}

.input-with-buttons.input-invalid .increment-btn {
  border-color: #ef4444;
  color: #ef4444;
}

.input-with-buttons input:disabled {
  background: var(--hover-bg);
  color: var(--text-secondary);
  cursor: not-allowed;
  border-color: var(--border-color);
}

.field-validation-icon {
  position: absolute;
  right: 2.5rem;
  width: 1rem;
  height: 1rem;
  pointer-events: none;
}

.field-validation-icon svg {
  width: 1rem;
  height: 1rem;
}

.field-validation-icon.valid {
  color: #34d399;
}

.increment-btn {
  width: 32px;
  height: 42px;
  background: var(--hover-bg);
  border: 1px solid var(--border-input);
  color: var(--text-primary);
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.125rem;
  font-weight: 600;
  transition: all 0.2s ease;
  user-select: none;
  flex-shrink: 0;
  border-radius: 0;
  padding: 0;
  line-height: 1;
}

.increment-btn:first-child {
  border-radius: 6px 0 0 6px;
  border-right: 1px solid var(--border-input);
}

.increment-btn:last-of-type {
  border-radius: 0 6px 6px 0;
  border-left: 1px solid var(--border-input);
}

.increment-btn:hover {
  background: #e5e7eb;
  color: var(--accent-text);
  transform: scale(1.05);
}

@media (prefers-color-scheme: dark) {
  .increment-btn:hover {
    background: #374151;
  }
}

[data-theme="dark"] .increment-btn:hover {
  background: #374151;
}

.increment-btn:active {
  background: #d1d5db;
  color: var(--accent-text);
  transform: scale(0.95);
}

@media (prefers-color-scheme: dark) {
  .increment-btn:active {
    background: #4b5563;
  }
}

[data-theme="dark"] .increment-btn:active {
  background: #4b5563;
}

.help-text {
  display: block;
  margin-top: 0.375rem;
  font-size: 0.8125rem;
  color: var(--text-secondary);
  line-height: 1.4;
}

.validation-error {
  display: block;
  margin-top: 0.375rem;
  font-size: 0.8125rem;
  color: #ef4444;
  line-height: 1.3;
  font-weight: 500;
}

@media (max-width: 640px) {
  .increment-btn {
    width: 40px;
    height: 44px;
    font-size: 1.25rem;
  }

  .input-with-buttons input {
    padding: 0.75rem 0.5rem;
    font-size: 0.9375rem;
    height: 44px;
  }

  .form-group label {
    font-size: 0.875rem;
  }
}

@media (max-width: 480px) {
  .increment-btn {
    width: 36px;
    height: 40px;
    font-size: 1.125rem;
    flex-shrink: 0;
  }

  .input-with-buttons {
    max-width: 100%;
    min-width: 0;
  }

  .input-with-buttons input {
    padding: 0.625rem 0.5rem;
    font-size: 0.875rem;
    flex: 1;
    height: 40px;
  }

  .form-group label {
    font-size: 0.8125rem;
  }
}
</style>
