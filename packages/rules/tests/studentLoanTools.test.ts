// The student loan plan quiz and repayment calculator: the plan rules cite
// gov.uk with a retrieved date and an archived copy, every answer resolves,
// and unset thresholds are reported rather than guessed.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PLANS, RulesUnavailableError, STUDENT_FINANCE_BODIES, STUDENT_LOAN_COURSES, STUDENT_LOAN_PLAN_RULES, studentLoanPlan, studentLoanPlanFor, studentLoanRepayment, studentLoanStartPeriods } from '../src/index';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

describe('student loan plan rules', () => {
	it('cite a gov.uk page with a verified date and an archived copy', () => {
		expect(STUDENT_LOAN_PLAN_RULES.source).toMatch(/^https:\/\/www\.gov\.uk\//);
		expect(STUDENT_LOAN_PLAN_RULES.verified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(existsSync(join(ROOT, STUDENT_LOAN_PLAN_RULES.archived))).toBe(true);
		const page = readFileSync(join(ROOT, STUDENT_LOAN_PLAN_RULES.archived), 'utf8');
		for (const p of studentLoanStartPeriods()) if (p.from) expect(page).toContain(p.label.replace(/^(On or after|Between) /, '').split(' and ')[0]);
	});

	it('build three start periods from the dates in the rules', () => {
		const periods = studentLoanStartPeriods();
		expect(periods.map((p) => p.label)).toEqual(['Before 1 September 2012', 'Between 1 September 2012 and 31 July 2023', 'On or after 1 August 2023']);
	});

	it('give a plan or a plain "not listed" for every combination', () => {
		for (const b of STUDENT_FINANCE_BODIES)
			for (const p of studentLoanStartPeriods())
				for (const c of STUDENT_LOAN_COURSES) {
					const m = studentLoanPlanFor(b.id, p.value, c.id);
					if (m) expect(PLANS).toContain(m.plan);
					const r = studentLoanPlan({ body: b.id, started: p.value, course: c.id, taxYear: '2026-27', asAt: '2026-11-30' });
					expect(r.headline.text).toBeTruthy();
					expect(r.rulesUsed.sources.some((s) => s.source === STUDENT_LOAN_PLAN_RULES.source)).toBe(true);
				}
	});

	it('names the plan in words that come from the rule', () => {
		const m = studentLoanPlanFor('sfe', 'earlier', 'undergraduate');
		expect(m?.sentence).toBe('gov.uk: if you applied to Student Finance England and started a course before 1 September 2012, any course puts you on Plan 1.');
	});

	it('reports an unset threshold in the quiz instead of guessing', () => {
		const r = studentLoanPlan({ body: 'saas', started: 'earlier', course: 'undergraduate', taxYear: '2027-28', asAt: '2027-04-06' });
		expect(r.headline.text).toBe('Plan 4');
		expect(r.facts.threshold).toBeUndefined();
		expect(r.warnings[0]).toMatch(/cannot be shown yet: .*Scottish Government/);
	});

	it('names the plan when the year had no rate for it', () => {
		const r = studentLoanPlan({ body: 'sfe', started: '2023-08-01', course: 'undergraduate', taxYear: '2025-26', asAt: '2025-04-06' });
		expect(r.headline.text).toBe('Plan 5');
		expect(r.figures).toEqual([]);
		expect(r.warnings[0]).toMatch(/cannot be shown: Plan 5 repayments were not collected in 2025\/26/);
	});
});

describe('student loan repayment calculator', () => {
	it('throws the rules-unavailable error for an unset threshold', () => {
		expect(() => studentLoanRepayment({ salary: 40000, plan: 'plan1', taxYear: '2027-28', asAt: '2027-04-06' })).toThrow(RulesUnavailableError);
	});

	it('says why next year cannot be compared when its threshold is unset', () => {
		const r = studentLoanRepayment({ salary: 40000, plan: 'plan5', taxYear: '2026-27', asAt: '2026-11-30' });
		expect(r.comparison?.amount).toBeNull();
		expect(r.comparison?.sentence).toMatch(/cannot be shown yet/);
	});

	it('compares Plan 2 with the frozen threshold next year', () => {
		const r = studentLoanRepayment({ salary: 40000, plan: 'plan2', taxYear: '2026-27', asAt: '2026-11-30' });
		expect(r.comparison?.difference).toBe(0);
	});

	it('cites a source on the repayment line', () => {
		const r = studentLoanRepayment({ salary: 40000, plan: 'plan4', taxYear: '2026-27', asAt: '2026-11-30' });
		expect(r.lines.find((l) => l.id === 'repayment')?.provenance?.source).toMatch(/^https:\/\/www\.gov\.uk\//);
	});
});
