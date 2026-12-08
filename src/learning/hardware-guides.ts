import type { HardwareGuide } from './types';

export const builtInLedGuide: HardwareGuide = {
  summary: 'This lesson works on real hardware without external parts. The Arduino Uno already connects the onboard “L” LED to D13, so the same sketch you run in simulation can be uploaded directly.',
  diagram: {
    id: 'uno-built-in-led',
    title: 'Use the Uno onboard LED',
    caption: 'D13 is already connected to the onboard LED labeled L. No breadboard wiring is required for the first output lessons.',
    parts: [],
    wires: [],
    connections: [
      { signal: 'D13', from: 'ATmega328P PB5', to: 'Onboard LED L', note: 'Already wired on the Uno' },
      { signal: 'USB', from: 'Computer', to: 'Uno USB-B', note: 'Upload + serial power' },
    ],
    steps: [
      'Connect the Arduino Uno to your computer with a USB-B cable.',
      'Select Arduino Uno and the correct serial port in the Arduino IDE.',
      'Upload the sketch from this lesson.',
      'Watch the onboard LED labeled “L” near D13.',
    ],
    notes: ['If the LED never changes, check that the board and serial port are selected correctly before changing the code.'],
  },
};

export const externalLedD7Guide: HardwareGuide = {
  summary: 'The simulator and real wiring use the same circuit: D7 drives current through a resistor and LED, then returns to GND. The resistor and LED polarity matter.',
  diagram: {
    id: 'uno-external-led-d7',
    title: 'External LED on D7',
    caption: 'A deterministic breadboard layout for the first external LED. The row labels are stable so diagrams can be generated from data instead of hand-drawn each time.',
    parts: [
      { id: 'r1', kind: 'resistor', from: 'e8', to: 'e12', label: '220Ω' },
      { id: 'led1', kind: 'led', at: 'f12', color: 'green', label: 'LED' },
    ],
    wires: [
      { from: 'UNO:D7', to: 'BB:e8', color: '#22c55e' },
      { from: 'BB:j13', to: 'UNO:GND', color: '#111827' },
    ],
    connections: [
      { signal: 'D7', from: 'Uno D7', to: 'resistor row e8', note: 'Firmware output' },
      { signal: 'LED anode', from: 'resistor row e12', to: 'LED long leg f12', note: 'Same numbered column, opposite side of trench' },
      { signal: 'LED cathode', from: 'LED short leg j13', to: 'Uno GND', note: 'Return path' },
    ],
    paths: [{ label: 'Current path', nodes: ['D7', 'e8', 'resistor', 'e12', 'f12', 'LED', 'j13', 'GND'] }],
    steps: [
      'Place a 220Ω resistor from row e8 to row e12.',
      'Place the LED with its long leg/anode in f12 and short leg/cathode in j13.',
      'Run a jumper from Arduino D7 to breadboard row e8.',
      'Run a jumper from row j13 back to Arduino GND.',
      'Upload the sketch and verify the external LED follows the simulation.',
    ],
    notes: ['If the LED does not light, flip its orientation before changing code. The short leg/flat side should return toward GND.'],
  },
};

export const pwmLedD9Guide: HardwareGuide = {
  summary: 'PWM lessons need the LED on a PWM-capable pin. D9 is one of the Uno pins that analogWrite() can drive with hardware PWM.',
  diagram: {
    id: 'uno-pwm-led-d9',
    title: 'PWM LED on D9',
    caption: 'The wiring is the same as a normal external LED, but the signal comes from D9 so analogWrite() can vary the duty cycle.',
    parts: [
      { id: 'r1', kind: 'resistor', from: 'e8', to: 'e12', label: '220Ω' },
      { id: 'led1', kind: 'led', at: 'f12', color: 'green', label: 'PWM LED' },
    ],
    wires: [
      { from: 'UNO:D9', to: 'BB:e8', color: '#22c55e' },
      { from: 'BB:j13', to: 'UNO:GND', color: '#111827' },
    ],
    connections: [
      { signal: 'D9 PWM', from: 'Uno D9', to: 'resistor row e8', note: 'analogWrite-capable pin' },
      { signal: 'LED anode', from: 'resistor row e12', to: 'LED long leg f12' },
      { signal: 'LED cathode', from: 'LED short leg j13', to: 'Uno GND' },
    ],
    paths: [{ label: 'PWM path', nodes: ['D9', 'e8', 'resistor', 'e12', 'f12', 'LED', 'j13', 'GND'] }],
    steps: [
      'Place a 220Ω resistor from row e8 to row e12.',
      'Place the LED with its anode in f12 and cathode in j13.',
      'Run a jumper from Arduino D9 to row e8.',
      'Run a jumper from row j13 back to Arduino GND.',
      'Use analogWrite(9, value) to control brightness with PWM.',
    ],
    notes: ['D9 matters here: not every Uno digital pin supports analogWrite().'],
  },
};

export const buttonD2Guide: HardwareGuide = {
  summary: 'For input lessons, use the Arduino internal pull-up. The real button only needs to connect D2 to GND when pressed, which matches the simulator’s active-low button.',
  diagram: {
    id: 'uno-button-d2',
    title: 'Active-low button on D2',
    caption: 'The button bridges the breadboard trench. Pressing it connects D2 to GND; INPUT_PULLUP keeps D2 HIGH when released.',
    parts: [
      { id: 'button1', kind: 'button', at: 'e10', label: 'Button' },
    ],
    wires: [
      { from: 'UNO:D2', to: 'BB:e10', color: '#38bdf8' },
      { from: 'BB:f12', to: 'UNO:GND', color: '#111827' },
    ],
    connections: [
      { signal: 'D2 input', from: 'Uno D2', to: 'button top-left leg e10', note: 'INPUT_PULLUP keeps this side HIGH when open' },
      { signal: 'GND return', from: 'button bottom-right leg f12', to: 'Uno GND', note: 'Pressing bridges D2 to ground' },
      { signal: 'Internal bridge', from: 'button side e10/e12', to: 'opposite side f10/f12', note: 'Button connects sides only when pressed' },
    ],
    paths: [{ label: 'Pressed path', nodes: ['D2', 'e10', 'button', 'f12', 'GND'] }],
    steps: [
      'Place the tactile button so it straddles the breadboard center trench around column 10.',
      'Connect Arduino D2 to the top-left leg row of the button.',
      'Connect the bottom-right leg row of the opposite side to Arduino GND.',
      'Use pinMode(2, INPUT_PULLUP) in code, so released reads HIGH and pressed reads LOW.',
    ],
    notes: ['Many tactile buttons have two internally connected pins per side. Rotate the button 90° if it seems permanently pressed.'],
  },
};

export const potentiometerA0Guide: HardwareGuide = {
  summary: 'Analog lessons use a potentiometer as a voltage divider. The center wiper feeds A0; the outside pins connect to 5V and GND.',
  diagram: {
    id: 'uno-pot-a0',
    title: '10k potentiometer on A0',
    caption: 'Turning the knob moves the wiper voltage between 0V and 5V, which analogRead(A0) converts to a 0–1023 count.',
    parts: [
      { id: 'pot1', kind: 'pot', at: 'f10', label: '10k pot' },
    ],
    wires: [
      { from: 'UNO:5V', to: 'BB:f9', color: '#ef4444' },
      { from: 'UNO:A0', to: 'BB:f10', color: '#f59e0b' },
      { from: 'UNO:GND', to: 'BB:f11', color: '#111827' },
    ],
    connections: [
      { signal: '5V', from: 'Uno 5V', to: 'pot outer leg f9' },
      { signal: 'A0', from: 'pot wiper f10', to: 'Uno A0', note: 'Measured voltage' },
      { signal: 'GND', from: 'pot outer leg f11', to: 'Uno GND' },
    ],
    paths: [{ label: 'Voltage divider', nodes: ['5V', 'f9', 'pot', 'f10', 'A0', 'f11', 'GND'] }],
    steps: [
      'Place the potentiometer so its three legs land in separate breadboard rows.',
      'Connect one outer leg to Arduino 5V.',
      'Connect the middle leg/wiper to Arduino A0.',
      'Connect the other outer leg to Arduino GND.',
      'If the value changes backward, swap the two outer-leg wires.',
    ],
  },
};
