// One page per commonly searched tax code, under /guides/<slug>/. Each page
// leads with what the code does, shows take-home on it against a comparison
// code at five salaries, and answers the questions people search for. Every
// figure comes from taxCodeCheck and the year's rules; the words come from
// the gov.uk tax code pages listed in each page's sources.

import { bandsFor, defaultTaxCode, resolve, taxCodeCheck, type Nation, type TaxCodeCheckResult } from '@money-resilience-hub/rules';
import { encodeSimpleShare, money, pct, TOOLS } from '@money-resilience-hub/calculators';
import { BUILD_DATE, CURRENT_YEAR } from '../config/site';
import { liveAmounts } from './pages';
import type { FaqPair } from './schema';

export interface TaxCodeRow {
	salary: number;
	salaryPage: string | null;
	/** The code's result, compared with the page's comparison code. */
	code: TaxCodeCheckResult;
}

export interface TaxCodePage {
	slug: string;
	/** The page title, at most 60 characters, leading with the answer. */
	title: string;
	h1: string;
	description: string;
	/** The code the page's figures use, e.g. BR or K100. */
	code: string;
	/** The code it is compared with in the table. */
	compareCode: string;
	compareLabel: string;
	answer: string;
	tableNote: string;
	sections: { h2: string; paras: string[] }[];
	faqs: FaqPair[];
	/** Slugs of two sibling code pages for the related links. */
	siblings: [string, string];
	sources: { href: string; title: string }[];
	rows: TaxCodeRow[];
	/** The checker with this code filled in, carried in the hash. */
	checkerHref: string;
	/** The least settled status among the figures on the page. */
	status: TaxCodeCheckResult['rulesUsed']['status'];
}

const year = CURRENT_YEAR;
const asAt = BUILD_DATE;
const Y = year.label;
const std = defaultTaxCode(year, asAt);
const pa = resolve(year.incomeTax.personalAllowance, 'incomeTax.personalAllowance', asAt).value;
const eng = bandsFor(year, 'england-ni');
const scot = bandsFor(year, 'scotland');
const rate = (bands: typeof eng, name: string) => (bands.find((b) => b.name === name)?.rate as number) ?? 0;
const basic = rate(eng, 'Basic rate');
const higher = rate(eng, 'Higher rate');
const additional = rate(eng, 'Additional rate');
const scotRate = (name: string) => pct(rate(scot, name));
/** Pay at which the higher rate starts on the standard allowance. */
const higherFrom = pa + ((eng.find((b) => b.name === 'Basic rate')?.upTo as number) ?? 0);

/** Example salaries for the tables: scenario inputs, not rules values. */
const SALARIES = [20000, 30000, 40000, 60000, 80000];
/** The salary the answers quote. */
const EXAMPLE = 30000;
const live = new Set(liveAmounts('salary'));

const check = (taxCode: string, salary: number) => taxCodeCheck({ taxCode, salary, taxYear: year.taxYear, asAt, compare: false });
const tCode = std.replace(/L$/, 'T');
const emergency = `${std} M1`;
const kCode = 'K100';

const GOV = {
	means: { href: 'https://www.gov.uk/tax-codes/what-your-tax-code-means', title: 'Tax codes: what your tax code means' },
	overview: { href: 'https://www.gov.uk/tax-codes', title: 'Tax codes: overview' },
	emergency: { href: 'https://www.gov.uk/tax-codes/emergency-tax-codes', title: 'Tax codes: emergency tax codes' },
	k: { href: 'https://www.gov.uk/tax-codes/k-in-your-tax-code', title: 'Tax codes: if you have a K in your tax code' },
	change: { href: 'https://www.gov.uk/tax-codes/why-tax-code-change', title: 'Tax codes: why your tax code might change' },
	rates: { href: 'https://www.gov.uk/income-tax-rates', title: 'Income Tax rates and Personal Allowances' },
	scotland: { href: 'https://www.gov.uk/scottish-income-tax/who-pays', title: 'Income Tax in Scotland: who pays' },
	scotRates: { href: 'https://www.gov.uk/scottish-income-tax', title: 'Income Tax in Scotland' },
	wales: { href: 'https://www.gov.uk/welsh-income-tax', title: 'Income Tax in Wales' },
	ni: { href: 'https://www.gov.uk/national-insurance/how-much-you-pay', title: 'National Insurance: how much you pay' },
};

function rowsFor(code: string, compareCode: string): TaxCodeRow[] {
	return SALARIES.map((salary) => ({ salary, salaryPage: live.has(salary) ? `/salary/${salary}/` : null, code: taxCodeCheck({ taxCode: code, compareCode, salary, taxYear: year.taxYear, asAt, compare: false }) }));
}

/** A whole-pound figure: no pence in running text. */
const m = (n: number) => money(n, 0);
const monthTax = (r: TaxCodeCheckResult) => m(r.breakdown.incomeTax.total / 12);
const more = (a: number, b: number) => `${m(Math.abs(a - b))} ${a > b ? 'more' : 'less'}`;

interface Draft extends Omit<TaxCodePage, 'rows' | 'checkerHref' | 'status' | 'compareLabel'> {
	compareLabel?: string;
}

function build(d: Draft): TaxCodePage {
	const rows = rowsFor(d.code, d.compareCode);
	const tool = TOOLS['tax-code-checker'];
	const checkerHref = `/calculators/tax-code-checker/${encodeSimpleShare(tool, { taxCode: d.code, salary: String(EXAMPLE), taxYear: year.taxYear })}`;
	const order = ['in-force', 'legislated', 'announced', 'unset'] as const;
	const status = rows.map((r) => r.code.rulesUsed.status).sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
	return { ...d, compareLabel: d.compareLabel ?? d.compareCode, rows, checkerHref, status };
}

const at = (code: string, salary = EXAMPLE) => check(code, salary);
const ex = { br: at('BR'), std: at(std), d0: at('D0'), zero: at('0T'), nt: at('NT'), k: at(kCode), t: at(tCode), s: at(`S${std}`), c: at(`C${std}`), e: at(emergency) };
const top = SALARIES[3];
const brTop = at('BR', top);
const zeroTop = at('0T', top);
const kCapped = at('K2500', 10000);
const kBeforeCap = kCapped.breakdown.incomeTax.bands.reduce((s, b) => s + b.tax, 0);
const sTop = at(`S${std}`, top);
const engTop = at(std, top);
const walesSame = SALARIES.every((s) => at(`C${std}`, s).breakdown.takeHome === at(std, s).breakdown.takeHome);

const drafts: Draft[] = [
	{
		slug: 'br-tax-code',
		title: `BR tax code: all pay taxed at ${pct(basic)}, no tax-free pay (${Y})`,
		h1: 'What does the BR tax code mean?',
		description: `BR taxes every pound from a job or pension at the ${pct(basic)} basic rate, with no allowance. Take-home on BR against ${std} at five salaries in ${Y}.`,
		code: 'BR',
		compareCode: std,
		answer: `BR means all pay from this job or pension is taxed at the basic rate of ${pct(basic)} from the first pound, with no tax-free allowance. On ${m(EXAMPLE)} a year that is ${m(ex.br.breakdown.incomeTax.total)} of income tax, ${more(ex.br.breakdown.incomeTax.total, ex.std.breakdown.incomeTax.total)} than on the standard code ${std}.`,
		tableNote: `National Insurance is the same in both columns, because a tax code only changes income tax.`,
		sections: [
			{
				h2: 'When BR is used',
				paras: [
					`gov.uk says BR is usually used for a second job or pension. Each job or pension has its own code, and the personal allowance of ${m(pa)} is normally given through one of them, so the other is taxed from the first pound.`,
					`D0 and D1 work the same way at the higher rate of ${pct(higher)} and the additional rate of ${pct(additional)}. They are also usually used for someone with more than one job or pension.`,
				],
			},
			{
				h2: 'BR and 0T are not the same',
				paras: [
					`Both give no allowance. 0T then taxes pay through the usual bands, so pay above ${m(higherFrom)} reaches the higher rate. BR keeps every pound at ${pct(basic)}. On ${m(top)} BR takes ${m(brTop.breakdown.incomeTax.total)} of income tax and 0T takes ${m(zeroTop.breakdown.incomeTax.total)}.`,
				],
			},
			{
				h2: 'SBR and CBR',
				paras: [`An S in front means the Scottish basic rate, ${scotRate('Basic rate')}. A C means the Welsh basic rate, which in ${Y} is ${pct(rate(bandsFor(year, 'wales'), 'Basic rate'))}.`],
			},
		],
		faqs: [
			{ q: `How much tax does BR take each month?`, a: `On ${m(EXAMPLE)} a year, BR takes ${monthTax(ex.br)} of income tax a month in ${Y}. The same pay on ${std} has ${monthTax(ex.std)} a month taken.` },
			{ q: 'Is BR an emergency tax code?', a: 'No. Emergency codes end in W1, M1 or X, and some payroll software prints NONCUM. BR is an ordinary code that taxes all of this pay at one rate.' },
			{ q: 'Does BR change National Insurance?', a: `No. National Insurance is worked out on pay, not on the tax code. On ${m(EXAMPLE)} it is ${m(ex.br.breakdown.nationalInsurance.total)} a year on BR and on ${std}.` },
			{ q: 'What is the difference between BR and D0?', a: `Both tax all of the pay at one rate with no allowance. BR uses the basic rate of ${pct(basic)}; D0 uses the higher rate of ${pct(higher)}. On ${m(EXAMPLE)} D0 takes ${m(ex.d0.breakdown.incomeTax.total)} a year against ${m(ex.br.breakdown.incomeTax.total)} on BR.` },
		],
		siblings: ['0t-tax-code', 'd0-tax-code'],
		sources: [GOV.means, GOV.overview, GOV.rates, GOV.ni],
	},
	{
		slug: 'd0-tax-code',
		title: `D0 tax code: all pay taxed at ${pct(higher)}, no tax-free pay (${Y})`,
		h1: 'What does the D0 tax code mean?',
		description: `D0 taxes every pound from a job or pension at the ${pct(higher)} higher rate, with no allowance. What it leaves at five salaries in ${Y}, against ${std}.`,
		code: 'D0',
		compareCode: std,
		answer: `D0 means all pay from this job or pension is taxed at the higher rate of ${pct(higher)}, with no tax-free allowance. On ${m(EXAMPLE)} a year that is ${m(ex.d0.breakdown.incomeTax.total)} of income tax, against ${m(ex.std.breakdown.incomeTax.total)} on the standard code ${std}.`,
		tableNote: `National Insurance is the same in both columns, because a tax code only changes income tax.`,
		sections: [
			{
				h2: 'When D0 is used',
				paras: [
					`gov.uk says D0 and D1 are usually used for someone with more than one job or pension. On the standard allowance the higher rate starts at ${m(higherFrom)} of total pay, so D0 on a second job taxes its pay as the top slice of income.`,
				],
			},
			{
				h2: 'D1, and the Scottish codes',
				paras: [
					`D1 taxes all of the pay at the additional rate of ${pct(additional)}. With an S in front the letters mean different Scottish rates: SD0 is the intermediate rate (${scotRate('Intermediate rate')}), SD1 the higher rate (${scotRate('Higher rate')}), SD2 the advanced rate (${scotRate('Advanced rate')}) and SD3 the top rate (${scotRate('Top rate')}). CD0 and CD1 are the Welsh versions of D0 and D1.`,
				],
			},
		],
		faqs: [
			{ q: 'How much tax does D0 take each month?', a: `On ${m(EXAMPLE)} a year, D0 takes ${monthTax(ex.d0)} of income tax a month in ${Y}, against ${monthTax(ex.std)} on ${std}.` },
			{ q: 'Does D0 change National Insurance?', a: `No. National Insurance is worked out on pay, not on the tax code. On ${m(EXAMPLE)} it is ${m(ex.d0.breakdown.nationalInsurance.total)} a year on any code.` },
			{ q: 'What is SD0?', a: `SD0 is the Scottish version, at the Scottish intermediate rate of ${scotRate('Intermediate rate')}, not the higher rate.` },
			{ q: 'Is D0 an emergency tax code?', a: 'No. Emergency codes end in W1, M1 or X. D0 is an ordinary code that taxes all of this pay at one rate.' },
		],
		siblings: ['br-tax-code', 's-tax-code'],
		sources: [GOV.means, GOV.rates, GOV.scotRates],
	},
	{
		slug: '0t-tax-code',
		title: `0T tax code: no tax-free pay, tax from the first pound`,
		h1: 'What does the 0T tax code mean?',
		description: `0T gives no personal allowance, so tax starts on the first pound and climbs through the usual bands. Take-home on 0T against ${std} at five salaries in ${Y}.`,
		code: '0T',
		compareCode: std,
		answer: `0T means there is no tax-free allowance on this pay, so income tax starts on the first pound and then goes through the usual bands. On ${m(EXAMPLE)} a year it takes ${more(ex.zero.breakdown.incomeTax.total, ex.std.breakdown.incomeTax.total)} income tax than ${std} in ${Y}, and ${more(ex.zero.breakdown.periods.monthly, ex.std.breakdown.periods.monthly)} take-home a month.`,
		tableNote: `National Insurance is the same in both columns, because a tax code only changes income tax.`,
		sections: [
			{
				h2: 'Why 0T is used',
				paras: [
					'gov.uk gives two reasons: the personal allowance has been used up, or a new employer does not have the details needed to give a code.',
					'0T can carry a W1, M1 or X ending. Then tax is worked out on each payslip alone, as with any emergency code.',
				],
			},
			{
				h2: '0T and BR',
				paras: [`Both give no allowance. 0T taxes pay through the bands, so pay above ${m(higherFrom)} reaches the higher rate of ${pct(higher)}; BR keeps all of it at ${pct(basic)}. On ${m(top)} 0T takes ${m(zeroTop.breakdown.incomeTax.total)} and BR ${m(brTop.breakdown.incomeTax.total)}.`],
			},
			{
				h2: 'S0T and C0T',
				paras: ['With an S in front, the pay goes through the Scottish bands from the first pound; with a C, the Welsh bands.'],
			},
		],
		faqs: [
			{ q: 'How much tax does 0T take each month?', a: `On ${m(EXAMPLE)} a year, 0T takes ${monthTax(ex.zero)} of income tax a month in ${Y}, against ${monthTax(ex.std)} on ${std}.` },
			{ q: 'Is 0T an emergency tax code?', a: 'Not on its own. An emergency code ends in W1, M1 or X. 0T is one of the codes a new employer can use when it does not have the details to give another.' },
			{ q: 'Does 0T change National Insurance?', a: `No. National Insurance is worked out on pay, not on the tax code. On ${m(EXAMPLE)} it is ${m(ex.zero.breakdown.nationalInsurance.total)} a year on any code.` },
		],
		siblings: ['br-tax-code', 'emergency-tax-code'],
		sources: [GOV.means, GOV.overview, GOV.rates],
	},
	{
		slug: 'nt-tax-code',
		title: `NT tax code: no income tax taken from this pay (${Y})`,
		h1: 'What does the NT tax code mean?',
		description: `NT means no income tax is taken from this job or pension. National Insurance still is. Take-home on NT against ${std} at five salaries in ${Y}.`,
		code: 'NT',
		compareCode: std,
		answer: `NT means no income tax is taken from this pay. National Insurance and any student loan repayment are still taken. On ${m(EXAMPLE)} a year NT leaves ${m(ex.nt.breakdown.periods.monthly)} a month, ${more(ex.nt.breakdown.periods.monthly, ex.std.breakdown.periods.monthly)} than ${std} in ${Y}.`,
		tableNote: `The difference is the whole of the income tax on ${std}. National Insurance is the same in both columns.`,
		sections: [
			{
				h2: 'What NT does not change',
				paras: [`A tax code only covers income tax. On ${m(EXAMPLE)} National Insurance is ${m(ex.nt.breakdown.nationalInsurance.total)} a year whether the code is NT or ${std}.`],
			},
			{
				h2: 'Who gets NT',
				paras: ['The gov.uk tax code page says only that NT means no tax is paid on this income. It does not list who gets it. HMRC tells the employer or pension provider which code to use.'],
			},
		],
		faqs: [
			{ q: 'Does NT mean no National Insurance?', a: `No. NT covers income tax only. On ${m(EXAMPLE)} National Insurance is ${m(ex.nt.breakdown.nationalInsurance.total)} a year.` },
			{ q: 'How much more is take-home on NT?', a: `On ${m(EXAMPLE)} a year, ${m(ex.nt.breakdown.takeHome)} against ${m(ex.std.breakdown.takeHome)} on ${std}: the ${m(ex.std.breakdown.incomeTax.total)} of income tax that ${std} takes.` },
			{ q: 'Who decides the code?', a: 'HMRC. It tells the employer or pension provider which code to use, and there is one code for each job or pension.' },
		],
		siblings: ['br-tax-code', 'k-tax-code'],
		sources: [GOV.means, GOV.overview, GOV.ni],
	},
	{
		slug: 'k-tax-code',
		title: `K tax codes: ${kCode} adds ${m(ex.k.meaning.kAddition)} to taxable pay (${Y})`,
		h1: 'What does a K tax code mean?',
		description: `A K code adds ten times its number to taxable pay, to collect tax on income not taxed elsewhere. ${kCode} against ${std} at five salaries, and the half-of-pay limit.`,
		code: kCode,
		compareCode: std,
		answer: `A K at the start of a code means income or benefits not taxed elsewhere come to more than the personal allowance. Ten times the number is added to taxable pay instead of being taken off, so ${kCode} adds ${m(ex.k.meaning.kAddition)}. On ${m(EXAMPLE)} a year that leaves ${m(ex.k.breakdown.periods.monthly)} a month, against ${m(ex.std.breakdown.periods.monthly)} on ${std}.`,
		tableNote: `National Insurance is the same in both columns, because a tax code only changes income tax.`,
		sections: [
			{
				h2: 'Why HMRC gives a K code',
				paras: [
					'gov.uk gives four examples of what a K code collects tax on: tax owed from an earlier year, the State Pension or taxable state benefits, a taxable company benefit such as a car, and savings interest above the Personal Savings Allowance.',
					'The tax on that other income is collected through the job or pension that carries the code.',
				],
			},
			{
				h2: 'The half of pay limit',
				paras: [
					`An employer or pension provider cannot take more than half of pre-tax pay under a K code. On K2500 and pay of ${m(10000)}, tax would come to ${m(kBeforeCap)}; the limit holds it to ${m(kCapped.breakdown.incomeTax.total)}.`,
				],
			},
		],
		faqs: [
			{ q: 'How is the K number worked out?', a: `The number is the amount by which untaxed income and deductions exceed the allowance, with the last digit dropped. ${kCode} means ${m(ex.k.meaning.kAddition)}.` },
			{ q: 'Does a K code mean I owe tax?', a: 'Not always. Tax owed from an earlier year is one of the four examples gov.uk gives; the others are income or benefits that are not taxed anywhere else.' },
			{ q: 'Can a K code take all my pay?', a: 'No. Tax under a K code cannot be more than half of the pay before tax.' },
			{ q: 'Does a K code change National Insurance?', a: `No. National Insurance is worked out on pay. On ${m(EXAMPLE)} it is ${m(ex.k.breakdown.nationalInsurance.total)} a year on ${kCode} and on ${std}.` },
		],
		siblings: ['t-tax-code', 'nt-tax-code'],
		sources: [GOV.k, GOV.means, GOV.change],
	},
	{
		slug: 't-tax-code',
		title: `${tCode} tax code: ${m(pa)} tax-free, same as ${std} (${Y})`,
		h1: 'What does T mean in a tax code?',
		description: `A T code works like an L code: the number times ten is tax-free pay. ${tCode} gives ${m(pa)} in ${Y}, the same take-home as ${std} at every salary.`,
		code: tCode,
		compareCode: std,
		answer: `T means the code includes other calculations to work out the personal allowance. The number works the same way as in an L code: ${tCode} gives ${m(ex.t.meaning.allowance)} of tax-free pay in ${Y}, so on ${m(EXAMPLE)} it leaves ${m(ex.t.breakdown.periods.monthly)} a month, the same as ${std}.`,
		tableNote: `The columns match because the allowance is the same. A T code with a different number gives a different allowance, in the same way as an L code.`,
		sections: [
			{
				h2: 'Why a T and not an L',
				paras: ['gov.uk says only that T means other calculations are used to work out the allowance. It does not list them. The code is shown in the HMRC app, in the online tax code check, on payslips and on a tax code notice.'],
			},
			{
				h2: 'Reading the number',
				paras: [`Multiply the number by ten for the tax-free pay in the year. ${tCode} gives ${m(ex.t.meaning.allowance)}. The allowance falls above ${m(resolve(year.incomeTax.taperStart, 'incomeTax.taperStart', asAt).value)} of income, as it does on an L code.`],
			},
		],
		faqs: [
			{ q: `Is ${tCode} the same as ${std}?`, a: `For the tax taken, yes: both give ${m(pa)} of tax-free pay in ${Y}, and on ${m(EXAMPLE)} both leave ${m(ex.t.breakdown.takeHome)} a year. The letter tells payroll and HMRC how the allowance was worked out.` },
			{ q: 'Is T an emergency tax code?', a: 'No. Emergency codes end in W1, M1 or X.' },
			{ q: 'Does a T code change National Insurance?', a: 'No. National Insurance is worked out on pay, not on the tax code.' },
		],
		siblings: ['k-tax-code', 'emergency-tax-code'],
		sources: [GOV.means, GOV.overview, GOV.change],
	},
	{
		slug: 'emergency-tax-code',
		title: `${emergency} and W1: emergency codes, taxed month by month`,
		h1: 'What do M1, W1 and X mean on a tax code?',
		description: `${emergency}, ${std} W1 and ${std} X are emergency codes: tax is worked out on each payslip alone. What that means, why it is used and how it is put right.`,
		code: emergency,
		compareCode: std,
		answer: `A code ending in W1, M1 or X is an emergency code. Tax is worked out on each week's or month's pay alone, as if the same pay came every period, instead of on pay so far in the tax year. ${emergency} gives about a twelfth of ${m(pa)} each month, around ${m(ex.e.meaning.periodAllowance.monthly)}.`,
		tableNote: `For a steady salary paid from the start of the tax year, the totals match: the emergency ending changes how tax is spread, not the allowance. The difference shows when pay changes or a job starts part way through the year.`,
		sections: [
			{
				h2: 'W1, M1 and X',
				paras: [`W1 is used for weekly pay, with about a fifty-second of the allowance each week (around ${m(ex.e.meaning.periodAllowance.weekly)} on ${std} W1). M1 is used for monthly pay. X is used when pay dates vary. Some payroll software prints NONCUM instead.`],
			},
			{
				h2: 'When an emergency code is used',
				paras: ['gov.uk lists a new job where the employer does not have details of earlier income and tax, and starting to get company benefits or the State Pension.'],
			},
			{
				h2: 'Why the tax can come out wrong',
				paras: ['On a normal code each payslip counts the allowance and tax for the whole year so far. On an emergency code it does not, so allowance from months with no pay in this job is not given, and tax already paid elsewhere is not counted. gov.uk says this could mean paying the wrong amount of tax.'],
			},
			{
				h2: 'How it is put right',
				paras: [
					'Giving the new employer a P45 from the last job lets it use the right code. HMRC usually sends an updated code to the employer and to you.',
					'gov.uk says that if too little tax was paid, the emergency code stays until the right tax for the year has been paid, and that if too much was paid a refund can be claimed. An emergency code lasts until the end of the tax year at most.',
				],
			},
		],
		faqs: [
			{ q: `What does ${emergency} mean?`, a: `The standard code ${std} on a month 1 basis: each month is taxed alone with about a twelfth of ${m(pa)} tax-free, around ${m(ex.e.meaning.periodAllowance.monthly)}.` },
			{ q: 'What does W1 mean?', a: `The same for weekly pay: each week is taxed alone with about a fifty-second of the allowance, around ${m(ex.e.meaning.periodAllowance.weekly)} on ${std} W1.` },
			{ q: 'Do I pay more tax on an emergency code?', a: 'It depends on pay earlier in the tax year. Someone starting a job part way through the year after months with no pay can pay more, because unused allowance from those months is not given. Someone paid the same every month from April pays the same total.' },
			{ q: 'Will I get the tax back?', a: 'gov.uk says that if too much tax was paid, a refund can be claimed. It also says HMRC usually updates the code and sends it to the employer.' },
		],
		siblings: ['0t-tax-code', 'br-tax-code'],
		sources: [GOV.emergency, GOV.means, GOV.change],
	},
	{
		slug: 's-tax-code',
		title: `S${std} tax code: S means Scottish income tax rates (${Y})`,
		h1: 'What does S mean in a tax code?',
		description: `An S at the start means pay is taxed at the Scottish rates. S${std} gives the same ${m(pa)} allowance as ${std}; the bands differ. Take-home compared in ${Y}.`,
		code: `S${std}`,
		compareCode: std,
		compareLabel: `${std} (England and Northern Ireland)`,
		answer: `An S at the start of a tax code means HMRC treats you as a Scottish taxpayer, so pay is taxed at the Scottish rates. S${std} gives the same ${m(pa)} of tax-free pay as ${std}. On ${m(EXAMPLE)} a year it leaves ${m(ex.s.breakdown.periods.monthly)} a month in ${Y}, against ${m(ex.std.breakdown.periods.monthly)} in England and Northern Ireland.`,
		tableNote: `National Insurance is the same across the UK, so the difference is all income tax.`,
		sections: [
			{
				h2: 'Who is a Scottish taxpayer',
				paras: ['gov.uk says you pay Scottish income tax if you live in Scotland. You may also pay it if you move to or from Scotland, have a home in Scotland and one elsewhere in the UK, have no home and spend more days in Scotland than elsewhere in the UK, or are a Member of the Scottish Parliament.'],
			},
			{
				h2: `The Scottish rates in ${Y}`,
				paras: [`${scot.map((b) => `${b.name} ${pct(b.rate as number)}`).join(', ')}. On ${m(top)} Scottish rates take ${m(sTop.breakdown.incomeTax.total)} of income tax, against ${m(engTop.breakdown.incomeTax.total)} in England and Northern Ireland.`],
			},
			{
				h2: 'Scottish single-rate codes',
				paras: [`S0T, SBR, SD0, SD1, SD2 and SD3 are the Scottish versions. SBR is the basic rate (${scotRate('Basic rate')}), SD0 the intermediate rate (${scotRate('Intermediate rate')}), SD1 the higher rate (${scotRate('Higher rate')}), SD2 the advanced rate (${scotRate('Advanced rate')}) and SD3 the top rate (${scotRate('Top rate')}).`],
			},
		],
		faqs: [
			{ q: 'Why does my tax code start with S?', a: 'HMRC has you down as a Scottish taxpayer, usually because you live in Scotland, so your employer or pension provider uses the Scottish rates.' },
			{ q: 'Is tax higher in Scotland?', a: `It depends on pay. On ${m(EXAMPLE)} the Scottish rates take ${more(ex.s.breakdown.incomeTax.total, ex.std.breakdown.incomeTax.total)} income tax a year than in England and Northern Ireland; on ${m(top)}, ${more(sTop.breakdown.incomeTax.total, engTop.breakdown.incomeTax.total)}.` },
			{ q: 'Does an S code change National Insurance?', a: 'No. National Insurance has the same rates and thresholds across the UK.' },
		],
		siblings: ['c-tax-code', 'd0-tax-code'],
		sources: [GOV.scotland, GOV.scotRates, GOV.means],
	},
	{
		slug: 'c-tax-code',
		title: `C${std} tax code: C means Welsh income tax rates (${Y})`,
		h1: 'What does C mean in a tax code?',
		description: `A C at the start means pay is taxed at the Welsh rates. C${std} gives the same ${m(pa)} allowance as ${std}. Take-home at five salaries in ${Y}.`,
		code: `C${std}`,
		compareCode: std,
		compareLabel: `${std} (England and Northern Ireland)`,
		answer: `A C at the start of a tax code means pay is taxed at the Welsh rates. C${std} gives the same ${m(pa)} of tax-free pay as ${std}. ${walesSame ? `In ${Y} the Welsh rates match those in England and Northern Ireland, so on ${m(EXAMPLE)} both leave ${m(ex.c.breakdown.periods.monthly)} a month.` : `On ${m(EXAMPLE)} it leaves ${m(ex.c.breakdown.periods.monthly)} a month, against ${m(ex.std.breakdown.periods.monthly)} in England and Northern Ireland.`}`,
		tableNote: walesSame ? `The columns match because the Welsh rates are the same as in England and Northern Ireland in ${Y}.` : 'National Insurance is the same across the UK, so the difference is all income tax.',
		sections: [
			{
				h2: 'Who pays Welsh rates',
				paras: [
					'gov.uk says you pay Welsh rates if you live in Wales. Someone who moves to or from Wales pays them if they lived in Wales for longer than anywhere else in the UK in the tax year. With homes in Wales and elsewhere, the main home decides.',
					'After a move, the new rate is backdated to the start of the tax year and adjusted through PAYE.',
				],
			},
			{ h2: 'Welsh single-rate codes', paras: ['C0T, CBR, CD0 and CD1 are the Welsh versions of 0T, BR, D0 and D1.'] },
		],
		faqs: [
			{ q: 'Why does my tax code start with C?', a: 'HMRC has you down as a Welsh taxpayer, usually because you live in Wales, and adds a C so the Welsh rates are used.' },
			{ q: 'Is tax higher in Wales?', a: walesSame ? `Not in ${Y}: the Welsh rates are the same as in England and Northern Ireland, so the same pay leaves the same take-home.` : `On ${m(EXAMPLE)} the Welsh rates take ${more(ex.c.breakdown.incomeTax.total, ex.std.breakdown.incomeTax.total)} income tax a year than in England and Northern Ireland.` },
			{ q: 'Does a C code change National Insurance?', a: 'No. National Insurance has the same rates and thresholds across the UK.' },
		],
		siblings: ['s-tax-code', 'br-tax-code'],
		sources: [GOV.wales, GOV.means],
	},
];

export const TAX_CODE_PAGES: TaxCodePage[] = drafts.map(build);

export function taxCodePage(slug: string): TaxCodePage {
	const p = TAX_CODE_PAGES.find((x) => x.slug === slug);
	if (!p) throw new Error(`No tax code page with the slug ${slug}`);
	return p;
}

/** The nation a page's code is taxed under, for labels. */
export function nationOf(p: TaxCodePage): Nation {
	return p.rows[0].code.nation;
}
