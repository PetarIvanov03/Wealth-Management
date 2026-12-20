import { describe, expect, it } from 'vitest';
import { compileExpression, ExpressionError } from './expression';

const ev = (src: string, scope: Record<string, number> = {}) => compileExpression(src).evaluate(scope);

describe('compileExpression', () => {
  it('evaluates the gold formula', () => {
    // 5 bars × 1 g × €118.40/g × (1 − 6 %) = 556.48
    expect(ev('quantity * gramsPerUnit * price * (1 - discountPct / 100)', { quantity: 5, gramsPerUnit: 1, price: 118.4, discountPct: 6 })).toBeCloseTo(
      556.48,
      10,
    );
  });

  it('respects precedence, associativity and unary minus', () => {
    expect(ev('1 + 2 * 3')).toBe(7);
    expect(ev('(1 + 2) * 3')).toBe(9);
    expect(ev('10 - 4 - 3')).toBe(3);
    expect(ev('100 / 10 / 2')).toBe(5);
    expect(ev('-2 ^ 2')).toBe(-4);
    expect(ev('2 ^ 3 ^ 2')).toBe(512);
    expect(ev('--3')).toBe(3);
    expect(ev('7 % 3')).toBe(1);
    expect(ev('1.5e2 + .5')).toBe(150.5);
  });

  it('supports comparisons, logic and if/then/else', () => {
    expect(ev('if value > 100 then 1 else 0', { value: 150 })).toBe(1);
    expect(ev('a > 1 and b < 1', { a: 2, b: 0 })).toBe(1);
    expect(ev('not (a == 1) or 0', { a: 1 })).toBe(0);
    expect(ev('if a != 0 then 10 / a else 0', { a: 0 })).toBe(0);
  });

  it('supports the whitelisted functions only', () => {
    expect(ev('max(a, b, 3) + abs(-2) + min(4, 5)', { a: 1, b: 2 })).toBe(9);
    expect(ev('round(2.345, 2) + floor(1.9) + ceil(1.1) + sqrt(16)')).toBe(2.35 + 1 + 2 + 4);
    expect(() => compileExpression('alert(1)')).toThrow('Unknown function "alert"');
    expect(() => compileExpression('constructor(1)')).toThrow(ExpressionError);
    expect(() => compileExpression('toString(1)')).toThrow(ExpressionError);
    expect(() => compileExpression('abs(1, 2)')).toThrow('Wrong number of arguments');
  });

  it('has no property access, strings or code', () => {
    for (const src of ['a.b', 'a["b"]', "'x'", 'a = 1', 'a; b', '`x`', 'function()', '() => 1', 'a[0]', 'a ? 1 : 2']) {
      expect(() => compileExpression(src), src).toThrow(ExpressionError);
    }
  });

  it('only reads own scope variables', () => {
    const scope = Object.create({ inherited: 5 }) as Record<string, number>;
    expect(() => compileExpression('inherited').evaluate(scope)).toThrow('Unknown variable "inherited"');
    expect(() => compileExpression('constructor').evaluate({})).toThrow('Unknown variable');
    expect(() => compileExpression('__proto__').evaluate({})).toThrow('Unknown variable');
    expect(() => compileExpression('missing + 1').evaluate({})).toThrow('Unknown variable "missing"');
  });

  it('rejects non-finite results', () => {
    expect(() => ev('1 / 0')).toThrow('not a finite number');
    expect(() => ev('sqrt(-1)')).toThrow('not a finite number');
  });

  it('reports syntax errors', () => {
    expect(() => compileExpression('1 +')).toThrow('Unexpected end');
    expect(() => compileExpression('(1 + 2')).toThrow('Expected ")"');
    expect(() => compileExpression('1 2')).toThrow('Unexpected "2"');
    expect(() => compileExpression('if 1 then 2')).toThrow('Expected "else"');
    expect(() => compileExpression('1 $ 2')).toThrow('Unexpected character');
    expect(() => compileExpression('x'.repeat(501))).toThrow('longer than');
    expect(() => compileExpression('('.repeat(100) + '1' + ')'.repeat(100))).toThrow('nested too deeply');
  });

  it('lists the variables it reads', () => {
    expect([...compileExpression('quantity * price * fx + max(a, 1)').variables].sort()).toEqual(['a', 'fx', 'price', 'quantity']);
  });
});
