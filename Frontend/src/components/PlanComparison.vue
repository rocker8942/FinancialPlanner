<template>
  <section class="plan-comparison" aria-labelledby="comparison-heading">
    <!-- The title is the disclosure control. The panel starts collapsed; hiding it keeps the pinned baseline. -->
    <h3 id="comparison-heading">
      <button
        type="button"
        class="comparison-toggle"
        :aria-expanded="expanded"
        aria-controls="comparison-details"
        @click="expanded = !expanded"
      >
        <span>{{ t('planner.comparison.title') }}</span>
        <span v-if="baseline" class="comparison-pinned">{{ t('planner.comparison.pinned_status') }}</span>
        <svg class="chevron-icon" :class="{ open: expanded }" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path fill-rule="evenodd" d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" clip-rule="evenodd" />
        </svg>
      </button>
    </h3>

    <div id="comparison-details" v-show="expanded" class="comparison-details">
      <div class="comparison-header">
        <p>{{ t(baseline ? 'planner.comparison.pinned' : 'planner.comparison.help') }}</p>
        <button v-if="baseline" type="button" @click="baseline = null">{{ t('planner.comparison.clear') }}</button>
        <button v-else type="button" :disabled="blocked" @click="pin">{{ t('planner.comparison.pin') }}</button>
      </div>

      <label v-if="baseline && sharedAges.length" class="checkpoint">
        {{ t('planner.comparison.checkpoint') }}
        <select v-model.number="checkpointAge">
          <option v-for="age in sharedAges" :key="age" :value="age">{{ age }}</option>
        </select>
      </label>
      <p v-if="baseline && !sharedAges.length" role="status">{{ t('planner.comparison.no_overlap') }}</p>

      <table>
        <caption>{{ t('planner.comparison.dollar_basis') }}</caption>
        <thead>
          <tr>
            <th scope="col">{{ t('planner.comparison.metric') }}</th>
            <th v-if="baseline" scope="col">{{ t('planner.comparison.baseline') }}</th>
            <th scope="col">{{ t('planner.comparison.current') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label">
            <th scope="row">{{ row.label }}</th>
            <td v-if="baseline">{{ row.baseline }}</td>
            <td>{{ row.current }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import { useI18n } from 'vue-i18n';
import { useLocaleStore } from '../store/locale';
import { formatCurrency, formatPercentage } from '../utils/formatters';
import { findFirstCashShortfall } from '../utils/calculations/financialPlanOrchestrator';
import type { FinancialProfile, YearlyWealth } from '../utils/models/FinancialTypes';

const props = defineProps<{ profile: FinancialProfile; projection: YearlyWealth[]; blocked: boolean }>();
const { t } = useI18n();
const localeStore = useLocaleStore();
const fmt = (value: number) => formatCurrency(value, localeStore.locale);
const pct = (value: number) => `${formatPercentage(value)}%`;

type Scenario = { profile: FinancialProfile; projection: YearlyWealth[] };
// The panel is collapsed on every fresh load. Only the page session holds it, like the baseline.
const expanded = ref(false);
// Each accepted draft produces a new profile and a new projection.
const baseline = shallowRef<Scenario | null>(null);
const preferredAge = ref<number | null>(null);
const sharedAges = computed(() => {
  const pinned = baseline.value;
  if (!pinned) return [];
  const firstAge = Math.max(pinned.profile.currentAge, props.profile.currentAge);
  const lastAge = Math.min(pinned.profile.deathAge, props.profile.deathAge);
  return props.projection.filter(row => row.age >= firstAge && row.age <= lastAge).map(row => row.age);
});
const checkpointAge = computed({
  get: () => {
    const ages = sharedAges.value;
    if (!ages.length || !baseline.value) return 0;
    const age = preferredAge.value ?? Math.max(baseline.value.profile.retireAge, props.profile.retireAge);
    return Math.min(ages[ages.length - 1], Math.max(ages[0], age));
  },
  set: age => { preferredAge.value = age; }
});

function pin() {
  preferredAge.value = null;
  baseline.value = { profile: props.profile, projection: props.projection };
}

// Same definition of "first shortfall" as the retire-at-62-or-65 comparison, so the two cannot disagree.
function firstShortfall({ projection, profile }: Scenario) {
  const first = findFirstCashShortfall(projection, profile);
  if (!first) return t('planner.comparison.no_shortfall');
  return t('planner.comparison.shortfall_at', { age: first.age, amount: fmt(first.amountToday) });
}

function wealthAtCheckpoint({ projection }: Scenario) {
  const row = projection.find(row => row.age === checkpointAge.value);
  return row ? fmt(row.inflationAdjustedWealth) : '—';
}

const rows = computed(() => {
  const current = { profile: props.profile, projection: props.projection };
  const row = (label: string, value: (scenario: Scenario) => string) => ({
    label, current: value(current), baseline: baseline.value ? value(baseline.value) : ''
  });
  return [
    ...(baseline.value && sharedAges.value.length ? [
      row(t('planner.comparison.wealth_at_age', { age: checkpointAge.value }), wealthAtCheckpoint)
    ] : []),
    row(t('planner.comparison.shortfall'), firstShortfall),
    row(t('planner.comparison.horizon'), ({ profile }) => t('planner.comparison.age_range', {
      start: profile.currentAge, end: profile.deathAge
    })),
    row(t('form.advanced.cpi_label'), ({ profile }) => pct(profile.cpiGrowthRate)),
    row(t('form.advanced.savings_growth_label'), ({ profile }) => pct(profile.savingsGrowthRate)),
    row(t('form.advanced.property_growth_label'), ({ profile }) => pct(profile.propertyGrowthRate)),
    ...(baseline.value ? [
      row(t('planner.comparison.retirement_age'), ({ profile }) => String(profile.retireAge)),
      row(t('form.income.expenses_label'), ({ profile }) => fmt(profile.expenses)),
      row(t('form.advanced.rental_yield_label'), ({ profile }) => pct(profile.propertyRentalYield)),
      row(t('form.advanced.mortgage_rate_label'), ({ profile }) => pct(profile.mortgageRate)),
      row(t(localeStore.locale === 'kr' ? 'planner.comparison.pension_growth' : 'form.advanced.super_rate_label'),
        ({ profile }) => pct(profile.superannuationRate))
    ] : [])
  ];
});
</script>

<style scoped>
.plan-comparison {
  padding: 0.5rem;
  border: 1px solid var(--border-color);
  border-radius: 0.5rem;
  background: var(--bg-card);
}

/* Same disclosure treatment as the form sections: a quiet full-width bar that highlights on hover. */
.comparison-toggle {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 0.5rem 0.75rem;
  border: 1px solid transparent;
  border-radius: 0.375rem;
  background: transparent;
  color: var(--accent-text);
  font: inherit;
  text-align: left;
  user-select: none;
}

.comparison-toggle:hover {
  border-color: var(--accent);
  background-color: var(--hover-bg);
}

.comparison-pinned {
  margin-left: auto;
  color: var(--text-secondary);
  font-size: 0.875rem;
  font-weight: 500;
}

.chevron-icon {
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
  margin-left: auto;
  opacity: 0.6;
  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.15s ease;
}

.comparison-toggle:hover .chevron-icon,
.chevron-icon.open {
  opacity: 1;
}

.chevron-icon.open {
  transform: rotate(180deg);
}

.comparison-details {
  padding: 0.5rem;
}

.comparison-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.75rem;
}

h3 {
  color: var(--accent-text);
  font-weight: 650;
  margin: 0;
}

p,
caption {
  margin: 0.25rem 0;
  color: var(--text-secondary);
  font-size: 0.875rem;
}

.checkpoint {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.75rem;
}

select {
  padding: 0.375rem;
  border: 1px solid var(--border-input);
  border-radius: 0.25rem;
  color: var(--text-primary);
  background: var(--bg-input);
}

table {
  width: 100%;
  margin-top: 0.625rem;
  border-collapse: collapse;
  font-size: 0.875rem;
}

caption {
  text-align: left;
}

th,
td {
  padding: 0.5rem 0.375rem;
  text-align: right;
  overflow-wrap: anywhere;
  border-bottom: 1px solid var(--border-color);
}

th:first-child {
  text-align: left;
}

td {
  font-variant-numeric: tabular-nums;
}

tbody tr:last-child > * {
  border-bottom: 0;
}
</style>
