/**
 * Tests for WeightCalculator — domain-specific perspective weight calculation
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { WeightCalculator, DomainType, WeightProfile } from './WeightCalculator';

describe('WeightCalculator', () => {
  let calc: WeightCalculator;

  beforeEach(() => {
    calc = new WeightCalculator();
  });

  describe('getProfile', () => {
    it('returns a profile for each known domain', () => {
      const domains: DomainType[] = [
        'factual', 'emotional', 'sensitive', 'creative', 'balanced',
        'technical', 'social', 'business', 'maritime', 'personal'
      ];
      for (const d of domains) {
        const p = calc.getProfile(d);
        expect(p).toBeDefined();
        expect(p.domain).toBe(d);
        expect(p.pathosWeight).toBeGreaterThan(0);
        expect(p.logosWeight).toBeGreaterThan(0);
        expect(p.ethosWeight).toBeGreaterThan(0);
      }
    });

    it('throws for unknown domain', () => {
      expect(() => calc.getProfile('nonexistent' as DomainType)).toThrow('Unknown domain');
    });

    it('returns factual profile with logos dominance', () => {
      const p = calc.getProfile('factual');
      expect(p.logosWeight).toBeGreaterThan(p.pathosWeight);
      expect(p.logosWeight).toBeGreaterThan(p.ethosWeight);
    });

    it('returns technical profile with high logos', () => {
      const p = calc.getProfile('technical');
      expect(p.logosWeight).toBe(0.70);
    });

    it('returns balanced profile with roughly equal weights', () => {
      const p = calc.getProfile('balanced');
      expect(Math.abs(p.pathosWeight - p.logosWeight)).toBeLessThan(0.01);
      expect(Math.abs(p.logosWeight - p.ethosWeight)).toBeLessThan(0.01);
    });

    it('returns emotional profile with pathos emphasis', () => {
      const p = calc.getProfile('emotional');
      expect(p.pathosWeight).toBeGreaterThan(p.logosWeight);
    });

    it('returns sensitive profile with ethos dominance', () => {
      const p = calc.getProfile('sensitive');
      expect(p.ethosWeight).toBeGreaterThan(p.pathosWeight);
      expect(p.ethosWeight).toBeGreaterThan(p.logosWeight);
    });

    it('returns maritime profile with logos dominance', () => {
      const p = calc.getProfile('maritime');
      expect(p.logosWeight).toBeGreaterThan(p.pathosWeight);
      expect(p.logosWeight).toBeGreaterThan(p.ethosWeight);
    });

    it('returns profile with description', () => {
      const p = calc.getProfile('maritime');
      expect(p.description.toLowerCase()).toContain('maritime');
      expect(p.description.length).toBeGreaterThan(10);
    });

    it('returns adjustment rules for maritime', () => {
      const p = calc.getProfile('maritime');
      expect(p.adjustmentRules.length).toBeGreaterThan(0);
      const ruleNames = p.adjustmentRules.map(r => r.name);
      expect(ruleNames).toContain('safety_critical');
      expect(ruleNames).toContain('weather_hazard');
    });
  });

  describe('setProfile', () => {
    it('updates weights and normalizes to sum of 1', () => {
      calc.setProfile('balanced', {
        pathosWeight: 2,
        logosWeight: 3,
        ethosWeight: 5,
      });
      const p = calc.getProfile('balanced');
      expect(p.pathosWeight).toBeCloseTo(0.2, 5);
      expect(p.logosWeight).toBeCloseTo(0.3, 5);
      expect(p.ethosWeight).toBeCloseTo(0.5, 5);
    });

    it('throws for unknown domain', () => {
      expect(() => calc.setProfile('invalid' as DomainType, {})).toThrow('Unknown domain');
    });

    it('preserves other fields when updating weights', () => {
      calc.setProfile('factual', { pathosWeight: 0.5, logosWeight: 0.3, ethosWeight: 0.2 });
      const p = calc.getProfile('factual');
      expect(p.adjustmentRules.length).toBeGreaterThan(0);
      expect(p.domain).toBe('factual');
    });
  });

  describe('calculateAdjustedWeights', () => {
    it('returns base profile when no matching rules', () => {
      const result = calc.calculateAdjustedWeights('balanced', 'generic content with no triggers');
      expect(result.pathosWeight).toBeCloseTo(0.333, 1);
      expect(result.logosWeight).toBeCloseTo(0.334, 1);
      expect(result.ethosWeight).toBeCloseTo(0.333, 1);
    });

    it('applies adjustments for matching content', () => {
      const result = calc.calculateAdjustedWeights(
        'sensitive',
        'This decision affects vulnerable populations and has rights implications.'
      );
      // The adjustment rules for sensitive domain should fire
      expect(result.adjustmentRules.length).toBeGreaterThan(0);
    });
  });

  describe('constructor with custom overrides', () => {
    it('applies custom overrides', () => {
      const customCalc = new WeightCalculator({
        pathosWeight: 0.5,
        logosWeight: 0.3,
        ethosWeight: 0.2,
      });
      // Custom overrides should be reflected
      const p = customCalc.getProfile('balanced');
      expect(p.pathosWeight).toBe(0.5);
    });
  });

  describe('maritime domain rules', () => {
    it('has safety critical rule with high priority', () => {
      const p = calc.getProfile('maritime');
      const safetyRule = p.adjustmentRules.find(r => r.name === 'safety_critical');
      expect(safetyRule).toBeDefined();
      expect(safetyRule!.perspective).toBe('ethos');
      expect(safetyRule!.priority).toBe(10);
    });

    it('has weather hazard rule', () => {
      const p = calc.getProfile('maritime');
      const weatherRule = p.adjustmentRules.find(r => r.name === 'weather_hazard');
      expect(weatherRule).toBeDefined();
      expect(weatherRule!.perspective).toBe('logos');
    });

    it('has crew welfare rule', () => {
      const p = calc.getProfile('maritime');
      const crewRule = p.adjustmentRules.find(r => r.name === 'crew_welfare');
      expect(crewRule).toBeDefined();
      expect(crewRule!.perspective).toBe('pathos');
    });

    it('has regulatory compliance rule', () => {
      const p = calc.getProfile('maritime');
      const regRule = p.adjustmentRules.find(r => r.name === 'regulatory_compliance');
      expect(regRule).toBeDefined();
      expect(regRule!.perspective).toBe('ethos');
    });
  });

  describe('weight sum normalization', () => {
    it('all default profiles sum to approximately 1', () => {
      const domains: DomainType[] = [
        'factual', 'emotional', 'sensitive', 'creative', 'balanced',
        'technical', 'social', 'business', 'maritime', 'personal'
      ];
      for (const d of domains) {
        const p = calc.getProfile(d);
        const sum = p.pathosWeight + p.logosWeight + p.ethosWeight;
        expect(sum).toBeCloseTo(1.0, 1);
      }
    });
  });
});
