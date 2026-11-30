// Two student loan tools: which repayment plan a borrower is on, from the
// gov.uk rules in data/student-loan-plans.json, and what a plan repays in a
// year and a month on a salary. The plan rules carry their own source and
// retrieved date; the thresholds and rates come from the tax year configs.
//
// Repayments: the yearly figure is the plan rate on pay above the annual
// threshold, rounded down to a pound (studentLoan.ts). The monthly figure is
// what payroll takes from a month's pay: the monthly threshold is a twelfth
// of the annual one rounded down to a penny, as gov.uk lists it, and each
// month's deduction is rounded down to a pound, as bonusTax.ts does.

import plansData from '../data/student-loan-plans.json' with { type: 'json' };
import { getYear, resolve, today, yearFor } from './config.ts';
import { nextYearLine } from './payShared.ts';
import { floorPound, round2 } from './rounding.ts';
import { asAtWithin, longDate, money, money0, pct, Used } from './simple.ts';
import { studentLoan } from './studentLoan.ts';
import { PLAN_LABEL, PLANS, RulesUnavailableError, type LedgerLine, type Plan, type Provenance, type SimpleResult, type Status, type YearConfig } from './types.ts';

export type StudentFinanceBody = 'sfe' | 'sfw' | 'saas' | 'sfni';
export type StudentLoanCourse = 'undergraduate' | 'pgce' | 'postgraduate' | 'advanced-learner' | 'short-course' | 'lifelong-learning';

interface PlanRule {
	body: StudentFinanceBody;
	from: string | null;
	to: string | null;
	courses: StudentLoanCourse[] | null;
	plan: Plan;
}

interface PlansData {
	value: { title: string; bodies: { id: StudentFinanceBody; label: string }[]; courses: { id: StudentLoanCourse; label: string }[]; rules: PlanRule[] };
	source: string;
	verified: string;
	status: Status;
	archived: string;
	note: string;
}

const DATA = plansData as unknown as PlansData;

/** Where the plan rules come from, for the ledger and the rules used box. */
export const STUDENT_LOAN_PLAN_RULES: Provenance & { archived: string; rules: readonly PlanRule[] } = {
	source: DATA.source,
	verified: DATA.verified,
	status: DATA.status,
	archived: DATA.archived,
	note: DATA.note,
	rules: DATA.value.rules,
};
export const STUDENT_FINANCE_BODIES = DATA.value.bodies;
export const STUDENT_LOAN_COURSES = DATA.value.courses;
export const STUDENT_LOAN_TOUCHES = /^studentLoans\./;

const bodyLabel = (b: StudentFinanceBody) => STUDENT_FINANCE_BODIES.find((x) => x.id === b)?.label ?? b;
const courseLabel = (c: StudentLoanCourse) => STUDENT_LOAN_COURSES.find((x) => x.id === c)?.label ?? c;

const EARLIEST = 'earlier';

function dayBefore(iso: string): string {
	const d = new Date(`${iso}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() - 1);
	return d.toISOString().slice(0, 10);
}

function dayAfter(iso: string): string {
	const d = new Date(`${iso}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + 1);
	return d.toISOString().slice(0, 10);
}

export interface StartPeriod {
	/** The first day of the period, or "earlier" for the period before the first date in the rules. */
	value: string;
	label: string;
	from: string | null;
	to: string | null;
}

/** The course start periods the rules distinguish, built from the dates in the data file. */
export function studentLoanStartPeriods(): StartPeriod[] {
	const starts = [...new Set(DATA.value.rules.map((r) => r.from).filter((d): d is string => !!d))].sort();
	const periods: StartPeriod[] = [{ value: EARLIEST, label: `Before ${longDate(starts[0])}`, from: null, to: dayBefore(starts[0]) }];
	starts.forEach((s, i) => {
		const next = starts[i + 1];
		periods.push(next ? { value: s, label: `Between ${longDate(s)} and ${longDate(dayBefore(next))}`, from: s, to: dayBefore(next) } : { value: s, label: `On or after ${longDate(s)}`, from: s, to: null });
	});
	return periods;
}

export interface PlanMatch {
	plan: Plan;
	rule: PlanRule;
	/** The gov.uk rule in words. */
	sentence: string;
}

function ruleSentence(r: PlanRule): string {
	const when = r.from && r.to ? `started a course between ${longDate(r.from)} and ${longDate(r.to)}` : r.from ? `started a course on or after ${longDate(r.from)}` : r.to ? `started a course before ${longDate(dayAfter(r.to))}` : 'whatever the start date';
	const what = r.courses ? r.courses.map((c) => courseLabel(c).replace(/^(An?|A) /, (a) => a.toLowerCase())).join(', ').replace(/, ([^,]*)$/, ' or $1') : 'any course';
	return `gov.uk: if you applied to ${bodyLabel(r.body)} and ${when}, ${what} puts you on ${PLAN_LABEL[r.plan]}.`;
}

/** The plan gov.uk lists for a body, a start period and a course, or null when gov.uk lists none. */
export function studentLoanPlanFor(body: StudentFinanceBody, started: string, course: StudentLoanCourse): PlanMatch | null {
	const period = studentLoanStartPeriods().find((p) => p.value === started) ?? studentLoanStartPeriods()[0];
	const day = period.from ?? period.to!;
	const rule = DATA.value.rules.find((r) => r.body === body && (!r.from || day >= r.from) && (!r.to || day <= r.to) && (!r.courses || r.courses.includes(course)));
	return rule ? { plan: rule.plan, rule, sentence: ruleSentence(rule) } : null;
}

export interface StudentLoanPlanInput {
	body: StudentFinanceBody;
	/** A start period value from studentLoanStartPeriods(). Ignored where the body has one plan whatever the date. */
	started: string;
	course: StudentLoanCourse;
	taxYear?: string;
	asAt?: string;
}

/** Which plan, with that plan's threshold and rate for the tax year. */
export function studentLoanPlan(input: StudentLoanPlanInput): SimpleResult {
	const requested = input.asAt ?? today();
	const year: YearConfig = input.taxYear ? getYear(input.taxYear) : yearFor(requested);
	const asAt = asAtWithin(requested, year);
	const used = new Used();
	const rulesProv: Provenance = { source: DATA.source, verified: DATA.verified, status: DATA.status };
	used.prov(rulesProv);
	const match = studentLoanPlanFor(input.body, input.started, input.course);
	const lines: LedgerLine[] = [];
	const warnings: string[] = [];
	const figures: SimpleResult['figures'] = [];
	const facts: Record<string, number | string> = { plan: match?.plan ?? 'none' };
	let note: string;

	const planResult = (): SimpleResult => ({
		tool: 'student-loan-plan',
		taxYear: year.taxYear,
		label: year.label,
		nation: 'england-ni',
		asAt,
		headline: { label: 'Your repayment plan', amount: 0, unit: '', text: match ? PLAN_LABEL[match.plan] : 'Not listed on gov.uk' },
		figures,
		note,
		lines,
		caption: `The repayment plan for ${bodyLabel(input.body)} and ${courseLabel(input.course).toLowerCase()}`,
		comparison: null,
		rulesUsed: used.rulesUsed(year, 'england-ni', asAt),
		warnings,
		facts,
	});

	if (!match) {
		const period = studentLoanStartPeriods().find((p) => p.value === input.started);
		note = `The gov.uk guide lists no plan for ${courseLabel(input.course).replace(/^(An?|A) /, (a) => a.toLowerCase())} with ${bodyLabel(input.body)}${period ? ` for a course started ${period.label.toLowerCase()}` : ''}. The plan is shown in the online repayment account.`;
		lines.push({ id: 'plan', label: 'Repayment plan', kind: 'info', rate: null, slice: null, amount: 0, sign: 0, provenance: rulesProv, text: 'Not listed', arithmetic: note });
	} else {
		const plan = match.plan;
		const cfg = year.studentLoans[plan];
		lines.push({ id: 'plan', label: 'Repayment plan', kind: 'info', rate: null, slice: null, amount: 0, sign: 0, provenance: rulesProv, text: PLAN_LABEL[plan], arithmetic: match.sentence });
		let rate: { value: number; provenance: Provenance };
		try {
			rate = resolve(cfg.rate, `studentLoans.${plan}.rate`, asAt);
		} catch (e) {
			if (!(e instanceof RulesUnavailableError)) throw e;
			// No rate either: the plan was not being repaid in that year. Name the plan and say why.
			const reason = (cfg.threshold.note ?? e.message.replace(/^[\w.[\]-]+: /, '')).replace(/\.$/, '');
			warnings.push(`${PLAN_LABEL[plan]} repayments for ${year.label} cannot be shown: ${reason}. Choose another tax year.`);
			note = `${PLAN_LABEL[plan]} had no threshold or rate in ${year.label}.`;
			return planResult();
		}
		used.add(rate);
		facts.rate = rate.value;
		try {
			const threshold = resolve(cfg.threshold, `studentLoans.${plan}.threshold`, asAt);
			used.add(threshold);
			facts.threshold = threshold.value;
			figures.push({ label: `Threshold in ${year.label}`, amount: threshold.value }, { label: 'Rate above it', amount: rate.value, rate: true });
			lines.push({ id: 'threshold', label: `${PLAN_LABEL[plan]} threshold a year`, kind: 'allowance', rate: null, slice: null, amount: threshold.value, sign: 0, provenance: threshold.provenance, arithmetic: `Nothing is repaid on income up to ${money(threshold.value)} a year in ${year.label}.` });
			note = `${PLAN_LABEL[plan]} repays ${pct(rate.value)} of income above ${money0(threshold.value)} a year in ${year.label}.`;
		} catch (e) {
			if (!(e instanceof RulesUnavailableError)) throw e;
			const reason = e.message.replace(/^[\w.[\]-]+: /, '').replace(/\.$/, '');
			figures.push({ label: 'Rate above the threshold', amount: rate.value, rate: true });
			warnings.push(`The ${PLAN_LABEL[plan]} threshold for ${year.label} cannot be shown yet: ${reason}. Choose another tax year, or check back once the rule is set.`);
			note = `${PLAN_LABEL[plan]} repays ${pct(rate.value)} of income above its threshold. The threshold for ${year.label} is not set yet.`;
		}
		lines.push({ id: 'rate', label: 'Rate above the threshold', kind: 'info', rate: rate.value, slice: null, amount: 0, sign: 0, provenance: rate.provenance, text: '', arithmetic: `${pct(rate.value)} of income above the threshold, counted before tax.` });
	}

	return planResult();
}

export interface StudentLoanRepaymentInput {
	/** Pay a year before tax, from one job. */
	salary: number;
	plan: Plan;
	taxYear?: string;
	asAt?: string;
	compare?: boolean;
}

/** What a plan repays in a year and through a month's payroll. */
export function studentLoanRepayment(input: StudentLoanRepaymentInput): SimpleResult {
	const requested = input.asAt ?? today();
	const year: YearConfig = input.taxYear ? getYear(input.taxYear) : yearFor(requested);
	const asAt = asAtWithin(requested, year);
	const plan: Plan = (PLANS as string[]).includes(input.plan) ? input.plan : 'plan2';
	const salary = Math.max(0, round2(input.salary || 0));
	const used = new Used();
	const sl = studentLoan(salary, plan, year, asAt);
	const rate = resolve(year.studentLoans[plan].rate, `studentLoans.${plan}.rate`, asAt);
	used.prov(sl.provenance);
	used.add(rate);

	const monthlyThreshold = Math.floor((sl.threshold / 12) * 100) / 100;
	const monthPay = round2(salary / 12);
	const monthSlice = round2(Math.max(0, monthPay - monthlyThreshold));
	const monthly = floorPound(monthSlice * sl.rate);
	const twelve = monthly * 12;
	const warnings: string[] = [];
	if (twelve !== sl.amount && sl.amount > 0) warnings.push(`Twelve monthly deductions come to ${money(twelve)}, ${money(Math.abs(twelve - sl.amount))} ${twelve < sl.amount ? 'less' : 'more'} than the yearly figure, because each month is rounded down to a pound.`);
	if (sl.amount > 0) warnings.push('Repayments come from each job paying over the threshold on its own. Pay from separate jobs is not added together.');

	const lines: LedgerLine[] = [
		{ id: 'salary', label: 'Pay a year', kind: 'income', rate: null, slice: null, amount: salary, sign: 1, provenance: null, arithmetic: 'Before tax and other deductions, including bonuses and overtime.' },
		{ id: 'threshold', label: `${PLAN_LABEL[plan]} threshold`, kind: 'allowance', rate: null, slice: null, amount: sl.threshold, sign: 0, provenance: sl.provenance, arithmetic: `Nothing is repaid on pay up to ${money(sl.threshold)} a year in ${year.label}.` },
		{
			id: 'repayment',
			label: `${PLAN_LABEL[plan]} repayment`,
			kind: 'deduction',
			rate: sl.rate,
			slice: sl.slice,
			amount: sl.amount,
			sign: -1,
			provenance: rate.provenance,
			arithmetic: sl.slice > 0 ? `${money(sl.slice)} above the threshold × ${pct(sl.rate)} = ${money(round2(sl.slice * sl.rate))}, rounded down to ${money(sl.amount)}.` : `${money(salary)} is not above ${money(sl.threshold)}, so nothing is repaid.`,
		},
		{
			id: 'monthly',
			label: 'Through payroll each month',
			kind: 'info',
			rate: sl.rate,
			slice: monthSlice,
			amount: monthly,
			sign: 0,
			provenance: sl.provenance,
			arithmetic: `A month's pay is ${money(monthPay)}. The monthly threshold is a twelfth of ${money0(sl.threshold)}, ${money(monthlyThreshold)}. ${monthSlice > 0 ? `${money(monthSlice)} × ${pct(sl.rate)} = ${money(round2(monthSlice * sl.rate))}, rounded down to ${money(monthly)}.` : 'Nothing is above it, so nothing is taken.'}`,
		},
	];

	const note = sl.amount > 0 ? `${PLAN_LABEL[plan]} repays ${pct(sl.rate)} of pay above ${money0(sl.threshold)} a year in ${year.label}.` : `${money0(salary)} is not above the ${PLAN_LABEL[plan]} threshold of ${money0(sl.threshold)} in ${year.label}, so nothing is repaid. Interest is still added to the balance.`;

	const result: SimpleResult = {
		tool: 'student-loan-repayment',
		taxYear: year.taxYear,
		label: year.label,
		nation: 'england-ni',
		asAt,
		headline: { label: `${PLAN_LABEL[plan]} repayment`, amount: sl.amount, unit: 'a year' },
		figures: [
			{ label: 'A month through payroll', amount: monthly },
			{ label: 'Threshold a year', amount: sl.threshold },
			{ label: 'Rate above it', amount: sl.rate, rate: true },
		],
		note,
		lines,
		caption: `${PLAN_LABEL[plan]} repayments on ${money0(salary)} in ${year.label}`,
		comparison: null,
		rulesUsed: used.rulesUsed(year, 'england-ni', asAt),
		warnings,
		facts: { plan, threshold: sl.threshold, rate: sl.rate, slice: sl.slice, yearly: sl.amount, monthlyThreshold, monthly, twelveMonths: twelve },
	};
	if (input.compare !== false) {
		result.comparison = nextYearLine(result, year, (taxYear, at) => studentLoanRepayment({ ...input, taxYear, asAt: at, compare: false }), 'repayment', (next) => {
			const t2 = resolve(next.studentLoans[plan].threshold, `studentLoans.${plan}.threshold`, next.starts).value;
			return t2 !== sl.threshold ? `The ${PLAN_LABEL[plan]} threshold moves from ${money0(sl.threshold)} to ${money0(t2)}.` : `The ${PLAN_LABEL[plan]} threshold stays at ${money0(sl.threshold)}.`;
		});
	}
	return result;
}
