import { describe, expect, it } from 'vitest';
import type { ReviewQueueItem } from '@bb/contracts';
import { areasForRole } from '@bb/contracts';
import { chordTarget, isTypingTarget, moveSelection, reviewAction, selectionAfterRemoval } from './keys';
import { centsToInput, environmentOf, inputToCents } from './format';
import { approveLock, approvalsLabel, bulkAvailable, bulkOffText, bulkReducer, bulkResultText, checksSummary, ratingLabel, rejectNote, type BulkState } from './review';
import { NAV_ORDER, navItems } from './nav';

const item = (over: Partial<ReviewQueueItem> = {}): ReviewQueueItem => ({
  id: 'd1',
  slug: 's',
  title: 'Kite day',
  collection: 'kids',
  category: 'animals',
  rating: 'kids',
  audience: 'kids',
  detailLevel: 'simple',
  orientation: 'portrait',
  pairing: 'not_applicable',
  ageBand: 'age_6_8',
  tags: [],
  previewUrl: '/p.png',
  masterUrl: '/m.svg',
  colouredUrl: '/c.png',
  checks: null,
  checksPassed: true,
  proposedRating: 'kids',
  prompt: null,
  approvals: [],
  needsSecondReview: false,
  ...over,
});

describe('admin console: review queue keyboard (ADM-3)', () => {
  const opts = { singleKeyEnabled: true, detailOpen: false };
  it('ADM-3 maps the documented shortcuts', () => {
    expect(reviewAction({ key: 'a' }, opts)).toBe('approve');
    expect(reviewAction({ key: 'r' }, opts)).toBe('reject');
    expect(reviewAction({ key: 's' }, opts)).toBe('sendBack');
    expect(reviewAction({ key: 'R', shiftKey: true }, opts)).toBe('rejectSelected');
    expect(reviewAction({ key: 'z' }, opts)).toBe('zoom');
    expect(reviewAction({ key: 'j' }, opts)).toBe('down');
    expect(reviewAction({ key: 'ArrowRight', shiftKey: true }, opts)).toBe('extendSelect');
    expect(reviewAction({ key: '3' }, { ...opts, detailOpen: true })).toEqual({ rating: '3' });
    expect(reviewAction({ key: '3' }, opts)).toBeNull();
  });
  it('ADM-3 shortcuts never fire in text fields, with modifiers, or when single-key shortcuts are off (WCAG 2.1.4)', () => {
    expect(reviewAction({ key: 'a', target: { tagName: 'INPUT', type: 'text' } }, opts)).toBeNull();
    expect(reviewAction({ key: 'a', target: { tagName: 'TEXTAREA' } }, opts)).toBeNull();
    expect(reviewAction({ key: 'a', target: { tagName: 'DIV', isContentEditable: true } }, opts)).toBeNull();
    expect(reviewAction({ key: 'a', ctrlKey: true }, opts)).toBeNull();
    expect(reviewAction({ key: 'a' }, { ...opts, singleKeyEnabled: false })).toBeNull();
    expect(reviewAction({ key: 'ArrowDown' }, { ...opts, singleKeyEnabled: false })).toBe('down');
    expect(isTypingTarget({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
  });
  it('ADM-3 grid selection stays inside the grid and follows removals', () => {
    expect(moveSelection(0, 'left', 6, 10)).toBe(0);
    expect(moveSelection(0, 'down', 6, 10)).toBe(6);
    expect(moveSelection(6, 'down', 6, 10)).toBe(6);
    expect(moveSelection(9, 'right', 6, 10)).toBe(9);
    expect(moveSelection(3, 'right', 6, 0)).toBe(-1);
    expect(selectionAfterRemoval(9, 9)).toBe(8);
    expect(selectionAfterRemoval(2, 9)).toBe(2);
    expect(chordTarget('g', 'r')).toBe('review');
    expect(chordTarget(null, 'r')).toBeNull();
  });
});

describe('admin console: review rules in the UI (MOD-3, MOD-6, SEED-7)', () => {
  it('MOD-6 approve is locked for the reviewer who gave the first kids approval, and for unseen designs', () => {
    const first = { reviewerId: 'u1', reviewerEmail: null, stage: 'first' as const, bulk: true, at: '' };
    expect(approveLock(item({ approvals: [first] }), 'u1')).toMatch(/different reviewer/);
    expect(approveLock(item({ approvals: [first] }), 'u2')).toBeNull();
    expect(approveLock(item({ rating: 'general', approvals: [first] }), 'u1')).toBeNull();
    expect(approveLock(item({ previewUrl: null }), 'u2')).toMatch(/without seeing/);
    expect(approvalsLabel(item({ approvals: [first] }))).toBe('1 of 2 approvals');
    expect(approvalsLabel(item({ rating: 'general' }))).toBeNull();
  });
  it('MOD-3 ratings and checks are shown in words', () => {
    expect(ratingLabel('kids', 'age_3_5')).toBe('Kids 3–5');
    expect(ratingLabel('general', null)).toBe('General');
    expect(checksSummary(item())).toEqual({ tone: 'success', text: 'Passed' });
    expect(checksSummary(item({ checksPassed: false, checks: { quality: { reasons: ['open_regions', 'cluttered'] } } }))).toEqual({ tone: 'warning', text: '2 flags' });
    expect(rejectNote('Other', ' ')).toEqual({ ok: false, error: 'Add a note for "Other"' });
    expect(rejectNote('Anatomy errors', 'hands')).toEqual({ ok: true, note: 'Anatomy errors: hands' });
  });
  it('SEED-7 bulk is offered only for one collection or category with passed checks, never for second review', () => {
    expect(bulkAvailable({ categoryId: 'c', checks: 'passed', stage: 'needs_first' })).toBe(true);
    expect(bulkAvailable({ checks: 'passed', stage: 'all' })).toBe(false);
    expect(bulkAvailable({ collection: 'kids', checks: 'all', stage: 'all' })).toBe(false);
    expect(bulkAvailable({ collection: 'kids', checks: 'passed', stage: 'needs_second' })).toBe(false);
  });
  it('SEED-7 the sample flow: all approved -> confirm; one reject -> bulk off (zero tolerance)', () => {
    let s: BulkState = bulkReducer({ step: 'idle' }, { type: 'sample', token: 't'.repeat(12), total: 12, sampleIds: ['a', 'b'] });
    s = bulkReducer(s, { type: 'decided', id: 'a', decision: 'approve' });
    expect(s.step).toBe('sampling');
    s = bulkReducer(s, { type: 'decided', id: 'zzz', decision: 'reject' });
    expect(s.step).toBe('sampling');
    s = bulkReducer(s, { type: 'decided', id: 'b', decision: 'approve' });
    expect(s).toEqual({ step: 'confirm', token: 't'.repeat(12), rest: 10, sample: 2 });

    let off: BulkState = bulkReducer({ step: 'idle' }, { type: 'sample', token: 'x'.repeat(12), total: 12, sampleIds: ['a', 'b'] });
    off = bulkReducer(off, { type: 'decided', id: 'a', decision: 'send_back' });
    expect(off).toEqual({ step: 'off', rejected: 1, sample: 2 });
    expect(bulkOffText(1, 10)).toBe('You rejected 1 of 10 in the sample, so bulk approval is off for this batch. Review the rest one by one, or take a new sample.');
    expect(bulkResultText({ approved: 114, firstApprovals: 64, skipped: 0 })).toBe('Approved 114. 64 kids designs now need a second reviewer. 0 skipped. Logged.');
  });
});

describe('admin console: shell (ADM-1, ADM-6)', () => {
  it('ADM-1 the nav lists only the areas for the role, in order, with hidden areas absent', () => {
    expect(navItems(areasForRole('support')).map((n) => n.area)).toEqual(['orders']);
    expect(navItems(areasForRole('owner')).map((n) => n.area)).not.toContain('uploads');
    expect(navItems(areasForRole('moderator')).map((n) => n.area)).toEqual(['uploads', 'reviews']);
    expect(NAV_ORDER[0]).toBe('review');
  });
  it('ADM-6 money inputs convert to integer cents and back', () => {
    expect(inputToCents('12.50')).toBe(1250);
    expect(inputToCents('$12')).toBe(1200);
    expect(inputToCents('0.5')).toBe(50);
    expect(inputToCents('1.234')).toBeNull();
    expect(inputToCents('-1')).toBeNull();
    expect(centsToInput(1999)).toBe('19.99');
  });
  it('ADM-1 the environment chip is always shown (staging warning, production danger)', () => {
    expect(environmentOf('admin.staging.brushandblush.com')).toEqual({ label: 'Staging', tone: 'warning' });
    expect(environmentOf('admin.brushandblush.com')).toEqual({ label: 'Production', tone: 'danger' });
    expect(environmentOf('localhost').label).toBe('Development');
  });
});
