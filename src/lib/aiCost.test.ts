import { describe, expect, it } from 'vitest';
import { estimateAiCostCents } from './aiCost';

describe('estimateAiCostCents — 5.5-modellen', () => {
    it('rekent claude-opus-5-5 tegen 4/20 dollar per miljoen', () => {
        // 1M in + 1M uit = $24 → × 0,93 = € 22,32
        expect(estimateAiCostCents({ model: 'claude-opus-5-5', tokens_input: 1_000_000, tokens_output: 1_000_000 })).toBe(2232);
    });
    it('rekent de 5.6-modellen tegen hun eigen prijs', () => {
        expect(estimateAiCostCents({ model: 'claude-opus-5-6', tokens_input: 1_000_000, tokens_output: 1_000_000 })).toBe(2232);
        expect(estimateAiCostCents({ model: 'claude-sonnet-5-6', tokens_input: 1_000_000, tokens_output: 1_000_000 })).toBe(1116);
        expect(estimateAiCostCents({ model: 'claude-sonnet-5-6', tokens_cache_read: 1_000_000 })).toBe(9);
    });
    it('valt voor claude-sonnet-5-5 niet terug op sonnet-5', () => {
        // cache-lezen 0,10 (niet 0,20 van sonnet-5): 1M → $0,10 → 9 cent
        expect(estimateAiCostCents({ model: 'claude-sonnet-5-5', tokens_cache_read: 1_000_000 })).toBe(9);
    });
    it('rekent claude-haiku-5-5 tegen 0,10/0,50', () => {
        // 10M in + 10M uit = $1 + $5 = $6 → € 5,58
        expect(estimateAiCostCents({ model: 'claude-haiku-5-5', tokens_input: 10_000_000, tokens_output: 10_000_000 })).toBe(558);
    });
});
