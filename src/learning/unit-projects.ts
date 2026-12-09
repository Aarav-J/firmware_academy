import type { CourseUnit, ExerciseGoal, ProjectStep } from './types';
import { CIRCUIT_SCENARIOS } from './circuit-model';

function project(title: string, description: string, starterCode: string, goals: ExerciseGoal[], hardware?: ProjectStep['hardware']): ProjectStep {
  return {
    kind: 'project', id: 'project', title: `Project: ${title}`, description, starterCode, hardware,
    goals: [{ id: 'build', label: 'Build the current sketch', rule: 'build' }, ...goals],
    artifactTitle: title,
    artifactShareCaption: `I built ${title.toLowerCase()} on Firmware Academy — a sketch I can run in the Arduino Uno simulator and take to hardware.`,
  };
}

/** No new goal rules: each TODO documents the part to demonstrate manually. */
const unitProjects: Record<string, ProjectStep> = {
  'connect-a-circuit': project('An external signal beacon',
    'An external LED flashes through a safe series resistor on D8. Connect D8 through the supplied 330-ohm resistor and forward-facing LED to GND, then repeat 250 ms HIGH and 750 ms LOW. Check both the actual circuit path and the measured output timing before downloading the sketch.',
    `void setup() {
  pinMode(8, OUTPUT);
}

void loop() {
  // TODO: drive D8 HIGH for 250 ms and LOW for 750 ms.
}
`, [
      { id: 'wiring', label: 'Connect a forward LED and current-limiting resistor from D8 to GND', rule: 'circuit-wiring' },
      { id: 'signal', label: 'D8 repeats 250 ms HIGH / 750 ms LOW', rule: 'timed-blink', pin: 8, highMs: 250, lowMs: 750 },
    ], CIRCUIT_SCENARIOS['external-led']),
  'meet-the-board': project('A 2 Hz beacon',
    'A pocket-sized beacon flashes twice a second with a measured 50% duty cycle. Configure D13 as OUTPUT, then repeat 250 ms HIGH and 250 ms LOW. Run for at least two seconds and inspect the analyzer: a full cycle is 500 ms; both halves must match. Download the sketch to show your signal.',
    `void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  // TODO: drive HIGH for 250 ms, then LOW for 250 ms.
}
`, [
      { id: 'rhythm', label: 'Observe at least two 250 ms HIGH / 250 ms LOW cycles on D13', rule: 'timed-blink', pin: 13, highMs: 250, lowMs: 250 },
      { id: 'duty', label: 'Measure 50% duty cycle on D13 (±5%)', rule: 'duty-cycle-match', pin: 13, highMs: 50 },
    ]),
  'read-inputs': project('A clean button mirror',
    'The onboard LED mirrors an active-low button without visible chatter. Use INPUT_PULLUP on D2 and OUTPUT on D13; keep reading without delay(). Filter bounce with millis(), aiming for less than 5 ms edge jitter after your debounce interval. Press and release at least three times. The automated mirror check allows 30 ms response; inspect the analyzer manually for the tighter jitter target.',
    `const byte buttonPin = 2;
const unsigned long debounceMs = 5;

void setup() {
  pinMode(buttonPin, INPUT_PULLUP);
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  // TODO: debounce changes using millis(), then mirror LOW as LED on.
}
`, [
      // TODO: mirrors-input checks a 30 ms response window, not sub-5 ms jitter or bounce suppression.
      { id: 'mirror', label: 'D13 follows every observed D2 press and release within 30 ms', rule: 'mirrors-input', pin: 13 },
    ]),
  'observe-and-debug': project('A three-state serial controller',
    'A button advances a three-step controller whose state is visible over serial. Use D2 with INPUT_PULLUP and cycle IDLE → ARMED → ACTIVE → IDLE, once per debounced press. Start Serial at 115200 and print exactly one line containing "press" plus the new state for each accepted press. Try at least six presses and inspect two full cycles. The checker verifies one logged event per debounced press, not the state names or ordering.',
    `enum State { IDLE, ARMED, ACTIVE };
State state = IDLE;

void setup() {
  pinMode(2, INPUT_PULLUP);
  Serial.begin(115200);
}

void loop() {
  // TODO: accept a debounced falling edge, advance state, print "press STATE".
}
`, [
      // TODO: reports-events counts accepted events; no existing rule validates serial state ordering.
      { id: 'events', label: 'Log one press event per debounced button press (at least two)', rule: 'reports-events' },
    ]),
  'make-it-responsive': project('An exponential breathing light',
    'A PWM LED breathes with an exponential brightness ramp while the loop stays responsive. Use PWM pin D9 and millis() to update analogWrite without delay(). Map a rising and falling phase through (exp(x) - 1) / (exp(1) - 1), with x from 0 to 1. For the measurement checkpoint, hold analogWrite(9, 128) while D2 is pressed; wait for a fresh steady analyzer window and check near 50% duty. Release to show the breathing animation; inspect low, middle, and high duty windows manually. The checker measures the held midpoint, not the curve.',
    `#include <math.h>
const byte pwmPin = 9;
unsigned long previousUpdate = 0;

void setup() {
  pinMode(pwmPin, OUTPUT);
  pinMode(2, INPUT_PULLUP);
}

void loop() {
  // TODO: hold duty 128 when pressed; otherwise update an exponential ramp.
  // Use unsigned millis() subtraction and a short update interval, never delay().
}
`, [
      // TODO: duty-tracks-input verifies an ADC input, not a temporal envelope. The closest applicable
      // rule is a measured midpoint; exponential shape and duty tracking across time remain manual.
      { id: 'midpoint', label: 'Hold D9 near 50% duty for the measurement checkpoint', rule: 'duty-cycle-match', pin: 9, highMs: 50 },
    ]),
  'handle-asynchronous-events': project('A press-count alarm',
    'A nonblocking alarm counts clean button presses and signals a threshold. Debounce D2 with a 50 ms quiet window, increment once per accepted falling edge, and print the count as the final number on each serial line. At three presses light D13 for 1000 ms using millis(), ignoring further alarm triggers until it expires while continuing to count. Press at least three times, then confirm the alarm turns off without blocking input. The checker compares the reported count to real debounced input; alarm timing is a manual demonstration.',
    `unsigned long lastChange = 0;
unsigned long alarmStarted = 0;
unsigned int count = 0;
bool alarmActive = false;

void setup() {
  pinMode(2, INPUT_PULLUP);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  // TODO: debounce, count, start the threshold alarm, and expire it with millis().
  // Print count last on every event line; keep the loop running during the alarm.
}
`, [
      // TODO: debounced-count verifies the count, not the threshold or alarm timeout.
      { id: 'count', label: 'Serial count matches at least two real debounced presses', rule: 'debounced-count' },
    ]),
  'talk-to-another-device': project('A serial-command light',
    'A line-based command parser controls the LED and echoes accepted commands. At 115200 baud accept newline-terminated on, off, and blink N (N from 1 to 20); echo the command, perform N nonblocking 250 ms HIGH / 250 ms LOW flashes, and reject invalid or overlong lines safely. Also accept the existing single-byte 1 and 0 test commands as on/off aliases. Send each line in the serial input, then send 1 or 0 to run the automated pin-state check. Demonstrate echo, invalid input, and blink counts manually; the checker only verifies the byte aliases.',
    `char line[32];
byte used = 0;

void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  // TODO: consume available bytes without blocking and bound-check line[].
  // Handle 1/0 aliases, newline commands, echo, and timed blink state.
}
`, [
      // TODO: uart-command-handled only understands 1/0, not on/off/blink N or echo.
      { id: 'command', label: 'D13 reflects the last 1 / 0 test command', rule: 'uart-command-handled', pin: 13 },
    ]),
  'store-data-across-resets': project('A counter that remembers',
    'An EEPROM-backed counter remembers accepted presses across simulation resets. Read address 0 on startup, treating erased 255 as zero. Debounce D2, increment modulo 255, and EEPROM.update(0, count) only on accepted presses. Print the stored byte at startup and after every update. Press twice, note the value, reset (do not rebuild), and verify the same value prints; press once more to continue counting. The checker verifies real EEPROM contents and serial readback, not that you performed a reset.',
    `#include <EEPROM.h>
byte count = 0;

void setup() {
  pinMode(2, INPUT_PULLUP);
  Serial.begin(115200);
  // TODO: load EEPROM[0], handle erased memory, and print the value.
}

void loop() {
  // TODO: debounce D2; increment, update EEPROM, and print on accepted presses.
}
`, [
      { id: 'readback', label: 'Print the actual byte at EEPROM address 0', rule: 'eeprom-round-trip' },
      // TODO: eeprom-persists-value verifies a non-erased byte, not a before/after reset comparison.
      { id: 'persist', label: 'Store a non-erased counter value in real EEPROM', rule: 'eeprom-persists-value' },
    ]),
  'final-project': project('A reaction-time arcade game',
    'A complete reaction-time game combines timed states, false-start lockout, and a serial scoreboard. Use D2 INPUT_PULLUP and D13 as the cue: a debounced press arms a round, wait a varying 1000–3000 ms, then light the cue. An early press cancels the round with a false-start message and 1000 ms lockout. A valid reaction turns off the cue and prints elapsed milliseconds, round count, and best time. Ignore presses during a 1000 ms result lockout, then return to idle. Use millis() throughout and accept one event per debounced edge. Print exactly one line containing "press" for every accepted input, including a false start, so event accounting can be checked. Demonstrate a valid round, a false start, a lockout press, and a second score; state behavior and scoreboard arithmetic remain manual checks.',
    `enum GameState { IDLE, WAITING, CUE, RESULT, LOCKOUT };
GameState state = IDLE;
unsigned long enteredAt = 0;
unsigned long cueAt = 0;
unsigned long bestMs = 0;
unsigned int rounds = 0;

void setup() {
  pinMode(2, INPUT_PULLUP);
  pinMode(LED_BUILTIN, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  // TODO: debounce D2 and account for each input once in a "press" line.
  // Advance timed states without delay(); print score, rounds, and best time.
  // Ignore game actions in RESULT/LOCKOUT, but keep input event accounting.
}
`, [
      // TODO: reports-events is the closest rule; it cannot validate reaction arithmetic or lockout.
      { id: 'events', label: 'Log every debounced press exactly once (at least two)', rule: 'reports-events' },
    ]),
  'read-analog-signals': project('A serial voltmeter',
    'An analog voltmeter turns a real A0 input into readable volts. Read A0, scale raw / 1023.0 * 5.0, and print the voltage at 115200 baud on a millis()-scheduled interval. With no input control in this project, A0 starts at 0 V; check the real ADC reading there and move to hardware with a potentiometer to show the full range.',
    `void setup() {
  Serial.begin(115200);
}

void loop() {
  // TODO: periodically print the A0 reading scaled to volts, without delay().
}
`, [{ id: 'volts', label: 'Report the actual simulated A0 voltage', rule: 'scales-measurement' }]),
  'control-outputs-with-pwm': project('A dimmable status light',
    'A PWM status light holds a measured quarter-brightness setting. Configure D9 as an output and use analogWrite to hold about 25% duty (64 out of 255). Observe several PWM cycles in the analyzer before checking; digitalWrite alone cannot generate this intermediate duty.',
    `void setup() {
  pinMode(9, OUTPUT);
  // TODO: set a quarter-scale PWM duty on D9.
}

void loop() {
}
`, [{ id: 'quarter', label: 'Measure approximately 25% duty on D9', rule: 'duty-cycle-match', pin: 9, highMs: 25 }]),
};

/** Append to the last lesson so existing lesson links, drafts, and step keys stay intact. */
export function withUnitProject(unit: CourseUnit): CourseUnit {
  const capstone = unitProjects[unit.id];
  if (!capstone || !unit.lessons.length) return unit;
  return { ...unit, lessons: unit.lessons.map((lesson, index) => index === unit.lessons.length - 1
    ? { ...lesson, durationMinutes: lesson.durationMinutes + 15, steps: [...lesson.steps, capstone] }
    : lesson) };
}
