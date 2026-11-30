// The two student loan tools in the calculators package: their share links
// round-trip, the quiz shows a plan name rather than a sum, and the copy
// text carries the plan.

import { describe, expect, it } from 'vitest';
import { TOOLS, decodeSimpleShare, defaultForm, encodeSimpleShare, renderLedger, renderSimpleFigure, simpleToText } from '../packages/calculators/src/index.ts';

const quiz = TOOLS['student-loan-plan'];
const calc = TOOLS['student-loan-repayment'];

describe('student loan tools', () => {
	it('round-trip a share link', () => {
		for (const [tool, form] of [
			[quiz, { body: 'sfw', started: 'earlier', course: 'pgce', taxYear: '2026-27' }],
			[calc, { salary: '42000', plan: 'postgraduate', taxYear: '2026-27' }],
		] as const) {
			const hash = encodeSimpleShare(tool, { ...defaultForm(tool), ...form });
			expect(decodeSimpleShare(tool, hash)).toEqual({ ...defaultForm(tool), ...form });
		}
	});

	it('reject a share link with a plan or body that does not exist', () => {
		const bad = encodeSimpleShare(calc, { salary: '1', plan: 'plan3', taxYear: '2026-27' });
		expect(decodeSimpleShare(calc, bad)).toBeNull();
	});

	it('show the plan name as the quiz headline and in the copy text', () => {
		const r = quiz.compute({ body: 'sfe', started: '2012-09-01', course: 'undergraduate', taxYear: '2026-27' }, '2026-11-30');
		const html = renderSimpleFigure(r);
		expect(html).toContain('<span class="figure-amount">Plan 2</span>');
		expect(html).not.toContain('£0');
		expect(renderLedger(r, { ratesPath: '/rates/2026-27/', amountHeading: quiz.amountHeading })).toContain('>Plan 2</td>');
		expect(simpleToText(r, 'https://example.test', '/calculators/student-loan-plan/')).toMatch(/^Your repayment plan: Plan 2 in 2026\/27/);
	});

	it('give the yearly repayment as the calculator headline', () => {
		const r = calc.compute({ salary: '33000', plan: 'plan1', taxYear: '2026-27' }, '2026-11-30');
		expect(r.headline.amount).toBe(549);
		expect(r.facts.monthly).toBe(45);
	});
});
