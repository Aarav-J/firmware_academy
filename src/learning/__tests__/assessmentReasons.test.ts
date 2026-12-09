import { describe, expect, it } from 'vitest';
import type { TraceEvent } from '../../contracts';
import { assessExercise } from '../assessment';
import { inputResponseReason, timedBlinkReason } from '../assessment-reasons';
import type { ExerciseStep, GoalRule, WorkbenchObservation } from '../types';

const pin = (pin: number, timeUs: number, level: 0 | 1): Extract<TraceEvent, { type: 'pin' }> => ({ type: 'pin', pin, timeUs, level });
const observation = (overrides: Partial<WorkbenchObservation> = {}): WorkbenchObservation => ({ built: true, state: 'running', timeUs: 5_000_000, pins: Array(20).fill(0), trace: [], serial: '', ...overrides });
const exercise = (rule: GoalRule): ExerciseStep => ({ id: 'test', kind: 'exercise', title: 'Test', paragraphs: [], starterCode: '', hints: [], goals: [{ id: rule, rule, label: rule, pin: 13, highMs: 250, lowMs: 250 }] });
const failure = (rule: GoalRule, overrides: Partial<WorkbenchObservation>) => {
  const result = assessExercise(exercise(rule), observation(overrides))[0];
  expect(result.passed).toBe(false);
  return result.detail;
};

describe('trace-derived assessment reasons', () => {
  it('distinguishes a pin that never rose from a short HIGH hold', () => {
    expect(failure('steady-high', { trace: [pin(13, 0, 0)] })).toContain('D13 never went HIGH');
    const pins = Array(20).fill(0); pins[13] = 1;
    expect(failure('steady-high', { pins, trace: [pin(13, 4_850_000, 1)] })).toContain('150.0 ms');
  });

  it('reports measured frequency, period, and exact out-of-tolerance timestamps', () => {
    const trace = [pin(13, 0, 1), pin(13, 200_000, 0), pin(13, 466_900, 1), pin(13, 666_900, 0), pin(13, 933_800, 1)];
    const detail = failure('timed-blink', { trace });
    expect(detail).toContain('Expected 2.00 Hz');
    expect(detail).toContain('Measured 2.14 Hz (period 466.9 ms)');
    expect(detail).toContain('HIGH 200.0 ms ending at t=0.20 s');
    expect(detail).toContain('LOW 266.9 ms ending at t=0.47 s');
    expect(detail).not.toMatch(/NaN|Infinity/);
    const changed = timedBlinkReason(13, trace.map(edge => ({ ...edge, timeUs: edge.timeUs * 2 })), 5_000_000, 250_000, 250_000);
    expect(changed).toContain('Measured 1.07 Hz (period 933.8 ms)');
  });

  it('reports an overdue current interval even when completed intervals were correct', () => {
    expect(failure('timed-blink', { trace: [pin(13, 0, 1), pin(13, 250_000, 0), pin(13, 500_000, 1), pin(13, 750_000, 0), pin(13, 1_000_000, 1)] })).toContain('current HIGH interval is 4000.0 ms');
  });

  it('reports the actual startup pulse and active-window durations', () => {
    const trace = [pin(13, 10_000, 1), pin(13, 152_000, 0)];
    expect(failure('delayed-low', { trace })).toContain('HIGH lasted 142.0 ms');
    expect(failure('state-sequence', { trace })).toContain('durations 142.0 ms');
  });

  it('reports late and absent button responses rather than generic delay advice', () => {
    const trace = [pin(2, 1_000_000, 0), pin(13, 1_142_000, 1)];
    const detail = failure('mirrors-input', { trace });
    expect(detail).toContain('D2 press observed at t=1.00 s');
    expect(detail).toContain('D13 did not go HIGH within 30.0 ms (saw 142.0 ms)');
    expect(failure('responsive-under-load', { trace })).toContain('within 50.0 ms (saw 142.0 ms)');
    expect(inputResponseReason(13, [pin(2, 1_000_000, 0)], [], 30_000, 3, true)).toContain('no matching output edge captured');
    expect(failure('mirrors-input', { trace: [] })).toContain('Observed 0 D2 transition(s)');
  });

  const threePresses = [pin(2, 0, 1), pin(2, 1_000_000, 0), pin(2, 1_100_000, 1), pin(2, 2_000_000, 0), pin(2, 2_100_000, 1), pin(2, 3_000_000, 0)];
  it.each([
    ['toggles-per-press', '3 presses and 0 D13 toggles'],
    ['debounced-count', 'actual D2 trace is 3'],
    ['reports-events', 'debounced press count is 3'],
    ['interrupt-count', '3 real falling edges occurred on D2'],
  ] as const)('%s includes measured press counts', (rule, expected) => {
    expect(failure(rule, { trace: threePresses, serial: 'count: 9' })).toContain(expected);
  });

  const pwm = [pin(13, 0, 1), pin(13, 300, 0), pin(13, 1000, 1), pin(13, 1300, 0), pin(13, 2000, 1)];
  it('includes measured PWM duty and the actual analog target', () => {
    expect(failure('duty-cycle-match', { trace: pwm })).toContain('30.0%');
    expect(failure('duty-tracks-input', { trace: pwm, analogVoltage: 4 })).toContain('At 4.00 V the expected duty cycle is about 80.0%');
  });

  it.each([
    ['reports-analog-value', 'about 818'],
    ['scales-measurement', 'actual input is 4.00 V'],
    ['hysteresis-indicator', 'D13 reads LOW at 4.00 V'],
  ] as const)('%s includes the observed input', (rule, expected) => {
    expect(failure(rule, { analogVoltage: 4, serial: '0' })).toContain(expected);
  });

  it('reports the last UART command and actual output level', () => {
    expect(failure('uart-command-handled', { lastSerialCommand: '1' })).toContain('Last Serial command: "1"; D13 is LOW');
  });

  it.each(['i2c-identifies-device', 'spi-identifies-device', 'i2c-handles-failure', 'spi-handles-failure'] as const)('%s quotes concrete Serial evidence', rule => {
    expect(failure(rule, { serial: 'ID=0' })).toContain('Observed 4 Serial characters; latest: "ID=0"');
  });

  it('distinguishes missing failure reports from missing last-good bus values', () => {
    expect(failure('i2c-handles-failure', { serial: 'ID=0x5A' })).toContain('failure report missing; last valid reading (0x5A or 0xA4) present');
    expect(failure('spi-handles-failure', { serial: 'error' })).toContain('failure report present; last valid reading (0x71) missing');
  });

  it('includes the actual stored byte for EEPROM checks', () => {
    expect(failure('eeprom-round-trip', { eeprom: 42, serial: '9' })).toContain('real EEPROM byte currently holds 42');
    expect(failure('eeprom-persists-value', { eeprom: 255 })).toContain('0xFF');
    expect(failure('eeprom-persists-value', {})).toContain('No EEPROM byte observation');
  });

  it('retains factual prerequisites without inferring unobserved electrical behavior', () => {
    expect(assessExercise(exercise('steady-high'), null)[0].detail).toContain('Build and run');
    expect(assessExercise(exercise('build'), null)[0].passed).toBe(false);
  });
});
