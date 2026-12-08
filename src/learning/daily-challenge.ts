import { measurePin, pinTransitions } from '../trace';
import { assessExercise } from './assessment';
import type { ExerciseGoal, ExerciseStep, GoalResult, WorkbenchObservation } from './types';

export type Challenge = {
  id: string;
  dateKey: string;
  title: string;
  premise: string;
  environment: 'arduino-uno';
  starterCode: string;
  goal: ExerciseGoal;
  xp: number;
  difficulty: 'guided' | 'challenge' | 'unassisted';
};

type ChallengeSeed = Omit<Challenge, 'dateKey' | 'environment'>;
const setup = (body: string, globals = '') => `// Finish the task in loop(). Build and run before checking.\n${globals}\nvoid setup() {\n${body}\n}\n\nvoid loop() {\n  // Your solution here.\n}\n`;

export const CHALLENGE_SEEDS: readonly ChallengeSeed[] = [
  {
    id: 'blink-without-delay', title: 'Blink without blocking', difficulty: 'guided', xp: 30,
    premise: 'Blink D13 for 250 ms on and 750 ms off using millis(), while D12 mirrors the active-low D2 button within 5 ms. Press and release twice while the LED blinks.',
    starterCode: setup('  pinMode(13, OUTPUT);\n  pinMode(12, OUTPUT);\n  pinMode(2, INPUT_PULLUP);', 'unsigned long changedAt = 0;\nbool lit = false;'),
    goal: { id: 'blink', label: 'D13 repeats 250 ms HIGH / 750 ms LOW; D12 stays responsive', rule: 'timed-blink', pin: 13, highMs: 250, lowMs: 750 },
  },
  {
    id: 'debounce-under-5ms', title: 'Count clean presses, respond fast', difficulty: 'challenge', xp: 40,
    premise: 'Count D2 presses once each and print the count at 9600 baud. Toggle D13 within 5 ms of each accepted press, then ignore bounce for 50 ms without blocking. Press at least three times.',
    starterCode: setup('  pinMode(2, INPUT_PULLUP);\n  pinMode(13, OUTPUT);\n  Serial.begin(9600);', 'unsigned int count = 0;\nunsigned long lastPress = 0;\nbool previous = HIGH;'),
    goal: { id: 'debounce', label: 'Serial count matches real presses, with D13 response under 5 ms', rule: 'debounced-count', pin: 13 },
  },
  {
    id: 'serial-echo-lines', title: 'Echo a complete line', difficulty: 'guided', xp: 30,
    premise: 'Buffer incoming UART bytes at 9600 baud until LF, ignore CR, then echo the buffered line followed by CRLF. Send A, CR, LF, then B, LF using the controls; wait between bytes.',
    starterCode: setup('  Serial.begin(9600);', 'char line[16];\nbyte used = 0;'),
    goal: { id: 'echo', label: 'Real UART output contains A and B as separate CRLF-terminated lines', rule: 'build' },
  },
  {
    id: 'pot-2hz-pwm', title: 'Slow PWM, live duty control', difficulty: 'challenge', xp: 40,
    premise: 'Generate 2 Hz software PWM on D13 with a 500 ms period and duty proportional to A0. Test at 1.25 V and 3.75 V, letting at least three cycles settle at each setting before checking.',
    starterCode: setup('  pinMode(13, OUTPUT);', 'unsigned long cycleStart = 0;'),
    goal: { id: 'pwm', label: 'D13 runs at 2 Hz and tracks A0 at both test voltages', rule: 'duty-tracks-input', pin: 13 },
  },
  {
    id: 'hysteresis-state-machine', title: 'Keep your state in the middle', difficulty: 'challenge', xp: 40,
    premise: 'Use two states: set D13 LOW below 2 V, HIGH above 3 V, and keep its state in between. Move A0 through 1 V → 2.5 V → 4 V → 2.5 V, pausing at each setting.',
    starterCode: setup('  pinMode(13, OUTPUT);', 'bool lit = false;'),
    goal: { id: 'hysteresis', label: 'D13 holds both LOW and HIGH at 2.5 V after crossing the thresholds', rule: 'hysteresis-indicator', pin: 13 },
  },
  {
    id: 'three-press-alarm', title: 'Every third press sounds the alarm', difficulty: 'unassisted', xp: 50,
    premise: 'After every third debounced D2 press, light D13 for 500 ms using millis(), then turn it off. Ignore presses during the alarm. Trigger two alarms with three separate presses each; check after the second finishes.',
    starterCode: setup('  pinMode(2, INPUT_PULLUP);\n  pinMode(13, OUTPUT);'),
    goal: { id: 'alarm', label: 'Two 500 ms alarm windows, each triggered by three accepted presses', rule: 'state-sequence', pin: 13, highMs: 500 },
  },
  {
    id: 'uart-command-handler', title: 'A tiny UART command protocol', difficulty: 'guided', xp: 30,
    premise: "Parse UART at 9600 baud: '1' lights D13, '0' turns it off, and other bytes do nothing. Send 1, then ?, then 0, then ? using the controls, pausing after each command.",
    starterCode: setup('  pinMode(13, OUTPUT);\n  Serial.begin(9600);'),
    goal: { id: 'uart', label: 'D13 follows 1 and 0 commands and ignores unknown bytes', rule: 'uart-command-handled', pin: 13 },
  },
];

/** Calendar arithmetic uses local date parts, never UTC conversion or elapsed DST hours. */
export function localDateKey(date = new Date()): string {
  if (!Number.isFinite(date.getTime())) throw new RangeError('A valid local date is required.');
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function getDailyChallenge(date = new Date()): Challenge {
  const dateKey = localDateKey(date);
  const day = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000);
  const index = ((day % CHALLENGE_SEEDS.length) + CHALLENGE_SEEDS.length) % CHALLENGE_SEEDS.length;
  return { ...CHALLENGE_SEEDS[index], goal: { ...CHALLENGE_SEEDS[index].goal }, dateKey, environment: 'arduino-uno' };
}

export function challengeExercise(challenge: Challenge): ExerciseStep {
  const analog = ['pot-2hz-pwm', 'hysteresis-state-machine'].includes(challenge.id);
  return {
    id: challenge.id, kind: 'exercise', title: challenge.title, paragraphs: [challenge.premise],
    starterCode: challenge.starterCode, goals: [challenge.goal],
    hints: challenge.difficulty === 'unassisted' ? [] : ['Use unsigned long for millis() timestamps and compare elapsed time by subtraction.', 'The check observes the compiled firmware, pin transitions, ADC input and UART output. Run the sketch and perform all requested interactions.'],
    ...(analog ? { analogInput: { pin: 0, label: 'A0 potentiometer', min: 0, max: 5 } } : {}),
    ...(challenge.id === 'serial-echo-lines' ? { serialCommands: [{ label: 'Send A', char: 'A' }, { label: 'Send B', char: 'B' }, { label: 'Send CR', char: '\r' }, { label: 'Send LF', char: '\n' }] } : {}),
    ...(challenge.id === 'uart-command-handler' ? { serialCommands: [{ label: 'Send 1', char: '1' }, { label: 'Send 0', char: '0' }, { label: 'Send ?', char: '?' }] } : {}),
  };
}

/** Session evidence supplements the regular exercise rules without inspecting source text. */
export class ChallengeEvidence {
  private trace: WorkbenchObservation['trace'] = [];
  private last: WorkbenchObservation | null = null;
  private dutySamples = new Set<number>();
  private hysteresisStage = 0;
  private uartStage = 0;
  private echoInputs = new Set<string>();
  private latestCommand = '';
  private commandChangedAt = 0;
  private analogVoltage: number | undefined;
  private analogChangedAt = 0;

  observe(value: WorkbenchObservation) {
    if (!value.built || (this.last && value.timeUs < this.last.timeUs)) {
      this.trace = []; this.last = null; this.dutySamples.clear(); this.hysteresisStage = 0; this.uartStage = 0; this.echoInputs.clear(); this.latestCommand = '';
      this.analogVoltage = undefined; this.analogChangedAt = 0; this.commandChangedAt = 0;
    }
    const previousTime = this.last?.timeUs ?? -1;
    // The live analyzer keeps a rolling window. Retain a bounded session window for multi-step tasks.
    this.trace.push(...value.trace.filter(event => event.timeUs > previousTime));
    this.trace = this.trace.filter(event => event.timeUs >= value.timeUs - 60_000_000).slice(-32_000);
    this.last = value;
    if (!value.built || !['running', 'paused'].includes(value.state)) return;
    const voltage = value.analogVoltage ?? 0;
    if (voltage !== this.analogVoltage) { this.analogVoltage = voltage; this.analogChangedAt = value.timeUs; }
    // Controls update React before the worker consumes the input. Never treat
    // that transient old pin state as evidence of retained hysteresis/UART state.
    const analogSettled = value.timeUs - this.analogChangedAt >= 20_000;
    const measured = measurePin(value.trace.filter(event => event.timeUs >= this.analogChangedAt), 13);
    for (const target of [1.25, 3.75]) {
      if (analogSettled && Math.abs(voltage - target) < 0.08 && measured && Math.abs(measured.frequency - 2) <= 0.1 && Math.abs(measured.duty - target * 20) <= 8) this.dutySamples.add(target);
    }
    const high = value.pins[13] === 1;
    const inBand = analogSettled && Math.abs(voltage - 2.5) < 0.08;
    if (this.hysteresisStage === 0 && analogSettled && voltage < 2 && !high) this.hysteresisStage = 1;
    else if (this.hysteresisStage === 1 && inBand && !high) this.hysteresisStage = 2;
    else if (this.hysteresisStage === 2 && analogSettled && voltage > 3 && high) this.hysteresisStage = 3;
    else if (this.hysteresisStage === 3 && inBand && high) this.hysteresisStage = 4;
    const command = value.lastSerialCommand ?? '';
    if (command !== this.latestCommand) {
      if (command) this.echoInputs.add(command);
      this.commandChangedAt = value.timeUs;
    }
    this.latestCommand = command;
    const commandSettled = value.timeUs - this.commandChangedAt >= 20_000;
    if (commandSettled) {
      if (this.uartStage === 0 && command === '1' && high) this.uartStage = 1;
      else if (this.uartStage === 1 && command === '?' && high) this.uartStage = 2;
      else if (this.uartStage === 2 && command === '0' && !high) this.uartStage = 3;
      else if (this.uartStage === 3 && command === '?' && !high) this.uartStage = 4;
    }
  }

  assess(challenge: Challenge, observation: WorkbenchObservation | null): GoalResult[] {
    const step = challengeExercise(challenge);
    const combined = observation ? { ...observation, trace: challenge.id === 'pot-2hz-pwm' ? observation.trace : this.trace } : null;
    // UART's final '?' deliberately preserves state; the standard rule verifies the last valid command.
    const standard = challenge.id === 'uart-command-handler' && combined && this.uartStage === 4 ? { ...combined, lastSerialCommand: '0' } : combined;
    const results = assessExercise(step, standard);
    if (!observation?.built || !['running', 'paused'].includes(observation.state)) return results.map(result => ({ ...result, passed: false, detail: 'Build and run your current sketch before checking.' }));
    let verified = false;
    let detail = '';
    const edges = pinTransitions(this.trace, 13);
    const rawPresses = pinTransitions(this.trace, 2).filter(edge => edge.level === 0);
    let lastPressUs = -Infinity;
    const acceptedPresses = rawPresses.filter(edge => {
      const accept = edge.timeUs - lastPressUs >= 50_000;
      lastPressUs = edge.timeUs;
      return accept;
    });
    switch (challenge.id) {
      case 'blink-without-delay': {
        const inputs = pinTransitions(this.trace, 2).filter((edge, index) => index > 0 || edge.level === 0);
        const outputs = pinTransitions(this.trace, 12);
        verified = acceptedPresses.length >= 2 && inputs.length >= 4 && inputs.every(input => outputs.some(output => output.level === 1 - input.level && output.timeUs >= input.timeUs && output.timeUs - input.timeUs < 5_000));
        detail = 'Press and release D2 twice; D12 must mirror each edge within 5 ms while D13 keeps blinking.';
        break;
      }
      case 'debounce-under-5ms':
        verified = acceptedPresses.length >= 3 && edges.filter((edge, index) => index > 0 || edge.level === 1).length === acceptedPresses.length && acceptedPresses.every(press => edges.some(edge => edge.timeUs >= press.timeUs && edge.timeUs - press.timeUs < 5_000));
        detail = 'Make three separate presses. D13 must toggle once per accepted press, within 5 ms; print only the count.';
        break;
      case 'serial-echo-lines':
        verified = this.echoInputs.has('A') && this.echoInputs.has('B') && this.echoInputs.has('\n') && /(?:^|\r\n)A\r\nB\r\n/.test(observation.serial ?? '');
        detail = 'Send A, CR, LF, then B, LF. The actual UART output must contain A\\r\\nB\\r\\n.';
        break;
      case 'pot-2hz-pwm':
        verified = this.dutySamples.size === 2 && Math.abs((measurePin(observation.trace, 13)?.frequency ?? 0) - 2) <= 0.1;
        detail = 'Observe stable 2 Hz output (±5%) at both 1.25 V and 3.75 V, with proportional duty.';
        break;
      case 'hysteresis-state-machine':
        verified = this.hysteresisStage === 4;
        detail = 'Move A0 through 1 V → 2.5 V → 4 V → 2.5 V. D13 must retain LOW, then HIGH, inside the band.';
        break;
      case 'three-press-alarm': {
        const rises = edges.filter(edge => edge.level === 1);
        let previousEnd = -Infinity;
        verified = rises.length >= 2 && rises.every(rise => {
          const end = edges.find(edge => edge.level === 0 && edge.timeUs > rise.timeUs)?.timeUs ?? Infinity;
          const presses = acceptedPresses.filter(press => press.timeUs > previousEnd && press.timeUs <= rise.timeUs);
          previousEnd = end;
          return presses.length === 3 && rise.timeUs - presses[2].timeUs < 50_000;
        });
        detail = 'Trigger two complete 500 ms alarms. Each rising edge must follow exactly three accepted presses; presses during the alarm do not count.';
        break;
      }
      case 'uart-command-handler':
        verified = this.uartStage === 4;
        detail = 'Send 1 → ? → 0 → ?. Observe HIGH → HIGH → LOW → LOW before checking.';
        break;
    }
    return results.map(result => ({ ...result, passed: result.passed && verified, detail: result.passed && verified ? 'Verified against live firmware output. Daily challenge complete.' : result.passed ? detail : result.detail }));
  }
}
