import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { calculateFinancialPlanModular, getExpenseForAssetDepletionAge, type FinancialProfile } from 'shared-calculations';
import { findOptimalExpense } from '../src/tools/optimizeExpense.js';

const profile: FinancialProfile = {
  propertyAssets: 0, savings: 0, mortgageBalance: 0, superannuationBalance: 0,
  mortgageRate: 0.06, superannuationRate: 0.07, savingsGrowthRate: 0.025,
  propertyGrowthRate: 0.03, propertyRentalYield: 0.033, cpiGrowthRate: 0.03,
  salary: 0, partnerSalary: 0, expenses: 0,
  currentAge: 30, retireAge: 65, deathAge: 90, partnerAge: 30, partnerRetireAge: 65,
  relationshipStatus: 'single', isHomeowner: false
};

const client = new Client({ name: 'optimizer-contract-test', version: '1.0.0' });
before(async () => {
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'src/index.ts'],
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    stderr: 'pipe'
  }));
});
after(() => client.close());

async function requestOptimization(input: FinancialProfile) {
  const response = await client.callTool({ name: 'optimize-expense', arguments: { profile: input } });
  assert.notEqual(response.isError, true);
  assert.ok(Array.isArray(response.content));
  const item = response.content[0];
  assert.equal(item.type, 'text');
  assert.equal(typeof item.text, 'string');
  return JSON.parse(item.text);
}

test('omits the recommendation, residual and convergence claim when no amount is feasible', async () => {
  const input = { ...profile, mortgageBalance: 50000 };
  const result = await requestOptimization(input);
  assert.deepEqual(result, {
    feasible: false,
    limitingFactor: 'working-cash-flow',
    optimizationIterations: result.optimizationIterations
  });
  assert.ok(result.optimizationIterations > 0);
  assert.equal(findOptimalExpense(input), 0);
  assert.equal(getExpenseForAssetDepletionAge(input, 80), 0);
});

test('returns a feasible constrained recommendation and the residual at the recommended amount', async () => {
  const result = await requestOptimization(profile);
  assert.equal(result.feasible, true);
  assert.equal(result.limitingFactor, 'working-cash-flow');
  assert.ok(result.optimalAnnualExpense > 0);
  assert.equal(result.optimalMonthlyExpense, Math.round(result.optimalAnnualExpense / 12));
  assert.equal(result.quickEstimate, findOptimalExpense(profile));
  assert.equal(typeof result.converged, 'boolean');
  const projection = calculateFinancialPlanModular({ ...profile, expenses: result.optimalAnnualExpense });
  assert.equal(result.finalWealthAtDeath, projection.finalNetSavings);
});
