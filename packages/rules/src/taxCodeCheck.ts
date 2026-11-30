// The tax code checker: what a code means, in words built from the year's
// rules, and what it does to take-home pay against the standard code. The
// prefix decides the nation: S is Scotland, C is Wales, none is England or
// Northern Ireland (Welsh rates match them in every recorded year, but the
// C prefix is what tells payroll to use them).

import { getYear, resolve, today, yearFor } from './config.ts';
import { bandsFor } from './incomeTax.ts';
import { round2 } from './rounding.ts';
import { nextYearLine, PAY_TOUCHES, useBreakdown } from './payShared.ts';
import { asAtWithin, money0, pct, Used } from './simple.ts';
import { takeHome } from './takeHome.ts';
import { defaultTaxCode, normaliseTaxCode, parseTaxCode } from './taxCode.ts';
import type { AllowanceResult, Breakdown, LedgerLine, Nation, SimpleResult, YearConfig } from './types.ts';

export const TAX_CODE_TOUCHES = PAY_TOUCHES;

export interface TaxCodeMeaning {
	/** The code as typed, trimmed and in capitals. */
	code: string;
	/** Prefix and code without the emergency ending, e.g. S1257L. */
	normalised: string;
	recognised: boolean;
	kind: AllowanceResult['kind'];
	prefix: 'S' | 'C' | null;
	/** Ends in W1, M1 or X. */
	emergency: boolean;
	nation: Nation;
	/** Tax-free pay the code gives before any taper. */
	allowance: number;
	/** For a K code, the amount added to taxable pay. */
	kAddition: number;
	/** The allowance spread over a month and a week, as an emergency code gives it (payroll tables round slightly differently). */
	periodAllowance: { monthly: number; weekly: number };
	/** For BR and D codes, the one band all pay is taxed in. */
	flatRate: { name: string; rate: number } | null;
	/** The standard code for the year with this code's prefix, e.g. S1257L. */
	standard: string;
	/** Plain sentences on what the code does, built from the year's rules. */
	sentences: string[];
}

export function nationForPrefix(prefix: 'S' | 'C' | null): Nation {
	return prefix === 'S' ? 'scotland' : prefix === 'C' ? 'wales' : 'england-ni';
}

/** What a tax code means in a tax year, in words. */
export function describeTaxCode(raw: string, year: YearConfig, asAt: string): TaxCodeMeaning {
	const typed = (raw ?? '').toUpperCase().replace(/\s+/g, '');
	const { prefix, nonCumulative } = normaliseTaxCode(typed);
	const nation = nationForPrefix(prefix);
	const parsed = parseTaxCode(typed, year, nation, asAt);
	const std = defaultTaxCode(year, asAt);
	const standard = `${prefix ?? ''}${std}`;
	const pa = resolve(year.incomeTax.personalAllowance, 'incomeTax.personalAllowance', asAt).value;
	const transfer = resolve(year.incomeTax.marriageAllowanceTransfer, 'incomeTax.marriageAllowanceTransfer', asAt).value;
	const taperStart = resolve(year.incomeTax.taperStart, 'incomeTax.taperStart', asAt).value;
	const taperRate = resolve(year.incomeTax.taperRate, 'incomeTax.taperRate', asAt).value;
	const bands = bandsFor(year, nation);
	const named = (name: string) => bands.find((b) => b.name === name);
	const flatNames: Record<string, string> =
		nation === 'scotland' ? { BR: 'Basic rate', D0: 'Intermediate rate', D1: 'Higher rate', D2: 'Advanced rate', D3: 'Top rate' } : { BR: 'Basic rate', D0: 'Higher rate', D1: 'Additional rate' };
	const flatBand = flatNames[parsed.kind] ? named(flatNames[parsed.kind]) : undefined;
	const flatRate = flatBand ? { name: flatBand.name, rate: flatBand.rate as number } : null;
	const sentences: string[] = [];

	if (!parsed.recognised) {
		sentences.push(`${typed || 'An empty code'} is not a tax code this checker recognises, so the standard code ${std} is used instead.`);
	} else if (flatRate) {
		sentences.push(`All pay from this job or pension is taxed at the ${flatRate.name.toLowerCase()} of ${pct(flatRate.rate)}, with no tax-free allowance.`);
		sentences.push('Codes like this are usually used for a second job or pension.');
	} else if (parsed.kind === 'NT') {
		sentences.push('No income tax is taken from this pay. National Insurance is still taken.');
	} else if (parsed.kind === '0T') {
		sentences.push('There is no tax-free allowance on this pay, so tax starts on the first pound and climbs through the usual bands.');
		sentences.push('It is used when the allowance has been used up or reduced to nothing, or when a new employer does not have the details needed to give a code.');
	} else if (parsed.kind === 'K') {
		sentences.push(`${money0(parsed.kAddition)} is added to taxable pay: ten times the number in the code. A K code means income or benefits not taxed elsewhere come to more than the personal allowance.`);
		sentences.push('Tax under a K code cannot be more than half of the pay it is taken from.');
	} else {
		const gives = `This code gives ${money0(parsed.fromCode)} of tax-free pay in the year: the number times ten.`;
		if (parsed.kind === 'M') sentences.push(`${gives} The M means a partner has transferred ${money0(transfer)} of their allowance through Marriage Allowance.`);
		else if (parsed.kind === 'N') sentences.push(`${gives} The N means ${money0(transfer)} of the allowance has been transferred to a partner through Marriage Allowance.`);
		else if (parsed.kind === 'T') sentences.push(`${gives} The T means the code includes other calculations to work out the allowance.`);
		else if (parsed.fromCode === pa) sentences.push(`${gives} That is the standard personal allowance.`);
		else sentences.push(`${gives} That is ${money0(Math.abs(pa - parsed.fromCode))} ${parsed.fromCode < pa ? 'less' : 'more'} than the standard personal allowance of ${money0(pa)}.`);
		sentences.push(`The allowance falls by ${money0(1)} for every ${money0(1 / taperRate)} of income above ${money0(taperStart)}.`);
	}
	if (prefix === 'S') sentences.push('The S means the pay is taxed at the Scottish rates.');
	if (prefix === 'C') sentences.push('The C means the pay is taxed at the Welsh rates.');
	if (nonCumulative) sentences.push('The W1, M1 or X ending makes it an emergency code: tax is worked out on each payslip alone, not on pay so far in the tax year.');

	return {
		code: typed,
		normalised: parsed.normalised,
		recognised: parsed.recognised,
		kind: parsed.kind,
		prefix,
		emergency: nonCumulative,
		nation,
		allowance: parsed.fromCode,
		kAddition: parsed.kAddition,
		periodAllowance: { monthly: round2(parsed.fromCode / 12), weekly: round2(parsed.fromCode / 52) },
		flatRate,
		standard,
		sentences,
	};
}

export interface TaxCodeCheckInput {
	taxCode: string;
	/** Pay from the job or pension the code is for, a year, before tax. */
	salary: number;
	/** The code to compare with; the year's standard code with the same prefix when not given. */
	compareCode?: string;
	taxYear?: string;
	asAt?: string;
	compare?: boolean;
}

/** Take-home pay on a code and on the standard code, for the checker and the code pages. */
export type TaxCodeCheckResult = SimpleResult & { meaning: TaxCodeMeaning; breakdown: Breakdown; standardBreakdown: Breakdown };

export function taxCodeCheck(input: TaxCodeCheckInput): TaxCodeCheckResult {
	const requested = input.asAt ?? today();
	const year: YearConfig = input.taxYear ? getYear(input.taxYear) : yearFor(requested);
	const asAt = asAtWithin(requested, year);
	const salary = Math.max(0, round2(input.salary || 0));
	const meaning = describeTaxCode(input.taxCode, year, asAt);
	const nation = meaning.nation;
	const used = new Used();
	const base = { gross: salary, taxYear: year.taxYear, asAt };
	const code = meaning.recognised ? meaning.code : meaning.standard;
	const other = input.compareCode ? describeTaxCode(input.compareCode, year, asAt) : meaning;
	const compareCode = other.recognised ? (input.compareCode ? other.code : other.standard) : other.standard;
	const b = takeHome({ ...base, nation, taxCode: code }, { withMarginal: false });
	const s = takeHome({ ...base, nation: other.nation, taxCode: compareCode }, { withMarginal: false });
	useBreakdown(used, b);
	useBreakdown(used, s);

	const difference = round2(b.takeHome - s.takeHome);
	const differenceMonth = round2(b.periods.monthly - s.periods.monthly);
	const same = Math.abs(difference) < 0.005;
	const lines: LedgerLine[] = [
		...b.lines,
		{
			id: 'standard',
			label: input.compareCode ? `Take-home on ${compareCode}` : `Take-home on the standard code ${compareCode}`,
			kind: 'info',
			rate: null,
			slice: null,
			amount: s.takeHome,
			sign: 0,
			provenance: null,
			arithmetic: same
				? `The same pay on ${compareCode} also leaves ${money0(s.takeHome)}.`
				: `The same pay on ${compareCode} leaves ${money0(s.takeHome)}, so ${meaning.recognised ? meaning.code : 'this code'} leaves ${money0(Math.abs(difference))} ${difference < 0 ? 'less' : 'more'} a year.`,
		},
	];

	const allowanceFigure =
		meaning.kind === 'K' ? { label: 'Added to taxable pay', amount: meaning.kAddition } : { label: 'Tax-free pay from the code', amount: meaning.allowance };
	const warnings = b.warnings.filter((w) => !/not a tax code this calculator recognises/.test(w));

	const result: TaxCodeCheckResult = {
		tool: 'tax-code-checker',
		taxYear: year.taxYear,
		label: year.label,
		nation,
		asAt,
		headline: { label: `Take-home pay on ${meaning.recognised ? meaning.code : meaning.standard}`, amount: b.periods.monthly, unit: 'a month' },
		figures: [
			allowanceFigure,
			{ label: 'Income tax a year', amount: b.incomeTax.total },
			{ label: `Against ${compareCode}, a month`, amount: differenceMonth },
		],
		note: meaning.sentences.join(' '),
		lines,
		caption: `Take-home pay on ${money0(salary)} under tax code ${meaning.recognised ? meaning.code : meaning.standard} in ${year.label}`,
		comparison: null,
		rulesUsed: used.rulesUsed(year, nation, asAt),
		warnings,
		facts: {
			code: meaning.code,
			normalised: meaning.normalised,
			kind: meaning.kind,
			recognised: meaning.recognised ? 'yes' : 'no',
			nation,
			allowance: meaning.allowance,
			kAddition: meaning.kAddition,
			incomeTax: b.incomeTax.total,
			nationalInsurance: b.nationalInsurance.total,
			takeHome: b.takeHome,
			monthly: b.periods.monthly,
			standardCode: compareCode,
			standardTakeHome: s.takeHome,
			difference,
			differenceMonth,
		},
		meaning,
		breakdown: b,
		standardBreakdown: s,
	};
	if (input.compare !== false) {
		result.comparison = nextYearLine(result, year, (taxYear, at) => taxCodeCheck({ ...input, taxYear, asAt: at, compare: false }), 'take-home pay a month on this code');
	}
	return result;
}
