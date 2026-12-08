# Firmware Academy Curriculum

> **Format:** Lesson → Knowledge Check → Lab (Codecademy-style)
>
> **Structure per step:**
> - **Read**: Short explanation (~2-4 paragraphs)
> - **Explore**: Interactive visualization
> - **Predict**: Knowledge check question
> - **Exercise**: Hands-on lab with real simulation

---

# Course 1: Arduino Fundamentals

**Big Project:** Reaction Time Game  
**Hardware Cost:** ~$20  
**Prerequisites:** Basic C (variables, functions, loops, conditionals)  
**Board:** Arduino Uno (ATmega328P)

## Bill of Materials

| Part | Qty | Purpose |
|------|-----|---------|
| Arduino Uno (clone) | 1 | Main board |
| USB-B cable | 1 | Programming |
| Breadboard (400pt) | 1 | Prototyping |
| Red LED | 2 | "Go" signal, status |
| Green LED | 2 | "React" signal, success |
| Yellow LED | 1 | Countdown |
| Tactile buttons | 2 | Player inputs |
| 220Ω resistors | 6 | LED current limiting |
| 10kΩ potentiometer | 1 | Difficulty control |
| Jumper wires | 20 | Connections |
| Piezo buzzer (optional) | 1 | Sound effects |

---

## Unit 0: What is Embedded?

**Goal:** Understand what embedded systems are, why they matter, and what you'll build.

### Lesson 0.1: Computers You Don't See

**Read:**
You use dozens of embedded systems every day without thinking about them. The microwave that heats your food, the thermostat controlling your home's temperature, the ABS system preventing your car from skidding — none of these run Windows or macOS. They run small, dedicated programs on microcontrollers.

A microcontroller is a complete computer on a single chip: processor, memory, and I/O all in one. Unlike your laptop, which runs many programs and waits for user input, a microcontroller typically runs one program forever, reacting to sensors and controlling outputs.

This course teaches you to program these tiny computers. By the end, you'll understand how to make hardware respond to the real world — a skill used in robotics, IoT, automotive, medical devices, aerospace, and more.

**Explore:** Interactive diagram showing embedded systems in everyday life (hover to reveal the microcontroller inside).

**Predict:** Which of these devices most likely contains a microcontroller?
- A) A wooden chair
- B) A digital kitchen timer
- C) A glass window
- **Answer: B** — The timer needs to count time and display it, requiring a small processor.

**Exercise:** None — this is context-setting.

---

### Lesson 0.2: Arduino vs. the Real World

**Read:**
Arduino is a platform that makes microcontrollers accessible. It provides a simple board (like the Uno), a simple language (C++ with helper functions), and a simple IDE. This simplicity is powerful for learning, but it hides complexity.

When you call `digitalWrite(13, HIGH)`, Arduino translates that into register writes on the ATmega328P chip. When you call `delay(1000)`, Arduino uses hardware timers behind the scenes. You'll start with these friendly abstractions, then later (in the STM32 course) you'll see what's really happening.

The Uno uses an ATmega328P microcontroller: 16 MHz clock, 32 KB flash (for your program), 2 KB RAM (for variables), and 1 KB EEPROM (for persistent storage). These specs sound tiny compared to your phone, but they're plenty for controlling LEDs, reading sensors, and building real devices.

**Explore:** Compare Arduino Uno specs to a modern smartphone. Visualize the size difference in memory, speed, and power consumption.

**Predict:** Why can a microcontroller with 2 KB of RAM still be useful?
- A) It runs a full operating system very slowly
- B) It runs one dedicated program that doesn't need much memory
- C) It downloads more RAM from the cloud
- **Answer: B** — Embedded programs are small and focused.

---

### Lesson 0.3: What You'll Build

**Read:**
Throughout this course, you'll build a reaction time game — a device that tests how fast you can respond to a signal. It sounds simple, but building it will teach you:

- Digital outputs (LEDs)
- Digital inputs (buttons)
- Timing and measurement
- Serial communication
- Analog inputs
- Interrupts
- Persistent storage

Each unit adds a feature. By Unit 11, you'll have a complete two-player game with a high score that survives power-off. And if you have the hardware (~$20), you can build the physical version alongside the simulation.

**Explore:** Preview of the final game: animated mockup showing countdown → reaction → score display.

**Predict:** What makes a reaction time measurement accurate?
- A) Checking the button as fast as possible
- B) Using precise timing hardware, not just counting loops
- C) Making the LED very bright
- **Answer: B** — We'll learn proper timing techniques.

---

## Unit 1: Meet the Board

**Goal:** Understand the program lifecycle (setup/loop), control a digital output.  
**Adds to game:** The LED that will become the "Go" signal.

### Lesson 1.1: Your First Output

**Read:**
A microcontroller runs your program and connects it to physical pins. On the Arduino Uno, the ATmega328P chip has pins that can be set HIGH (5V) or LOW (0V). Pin 13 has a built-in LED labeled "L" on the board — no wiring needed.

Arduino programs are called "sketches." Every sketch has two functions:
- `setup()` — runs once when the board powers on or resets
- `loop()` — runs repeatedly forever after setup

This is different from normal programs that run and exit. Embedded programs run until power is removed.

**Explore:** Step through the execution model: `setup()` runs → `loop()` runs → `loop()` runs → ...

**Predict:** A sketch finishes its `setup()` and enters an empty `loop()`. What happens?
- A) The board stops executing
- B) The board keeps calling the empty `loop()` forever
- C) The board resets and runs `setup()` again
- **Answer: B** — The loop continues even if empty.

**Exercise:** Light the built-in LED
- Configure pin 13 as OUTPUT using `pinMode()`
- Set it HIGH using `digitalWrite()`
- Run the simulation for 1 second
- **Goal:** LED stays lit for 1+ second

```c
void setup() {
  // Your code here
}

void loop() {
  // Nothing needed for a steady output
}
```

**Hardware path:** No external wiring needed — the Uno has a built-in LED on pin 13.

---

### Lesson 1.2: An Output Remembers

**Read:**
When you call `digitalWrite(13, HIGH)`, the pin doesn't just pulse briefly — it stays HIGH until you change it or the board resets. The microcontroller has hardware registers that hold the output state.

This means you don't need to keep calling `digitalWrite()` to keep an LED on. One call is enough. The state persists.

The `delay()` function pauses your sketch for a number of milliseconds. `delay(1000)` waits about one second. During the delay, your code doesn't run, but the hardware keeps its state.

**Explore:** Timeline visualization showing: `digitalWrite(HIGH)` → pin goes HIGH → `delay(1000)` → pin still HIGH → `digitalWrite(LOW)` → pin goes LOW.

**Predict:** You set pin 13 HIGH, then call `delay(1000)`, then set it LOW. What does the LED do during the delay?
- A) It turns off because no code is actively holding it on
- B) It stays on because the hardware register holds the state
- C) It blinks rapidly
- **Answer: B** — Output state persists.

**Exercise:** On, wait, off
- Turn LED on in setup
- Wait 1 second
- Turn LED off
- Observe at least 2 seconds of simulation
- **Goal:** LED is HIGH for 1 second, then LOW and stays LOW

---

### Lesson 1.3: Give the Loop a Rhythm

**Read:**
To blink an LED, put the changes in `loop()`. Each iteration: HIGH, wait, LOW, wait. When `loop()` finishes, Arduino calls it again, starting the next blink cycle.

The timing of your blink is controlled by the delays. `delay(500)` after HIGH and `delay(500)` after LOW gives a 1-second period (1 Hz), 50% duty cycle (on half the time).

Changing the delays changes the blink pattern. `delay(100)` and `delay(900)` gives a quick flash every second (10% duty cycle).

**Explore:** Interactive timing diagram. Adjust sliders for HIGH-time and LOW-time, see the resulting waveform and calculated frequency/duty cycle.

**Predict:** A blink uses `delay(250)` after HIGH and `delay(750)` after LOW. What's the duty cycle?
- A) 25% (on for 1/4 of the time)
- B) 75% (on for 3/4 of the time)
- C) 50% (equal on and off)
- **Answer: A** — 250ms on out of 1000ms total = 25%

**Exercise:** Create a specific blink pattern
- 250ms HIGH, 750ms LOW
- Run for at least 3 seconds
- **Goal:** Simulation verifies the timing matches ±5%

**Hardware path:** Still using built-in LED. Same code works on real board.

---

## Unit 2: Connect a Circuit

**Goal:** Wire an external LED on a breadboard, understand series circuits.  
**Adds to game:** External "Go" and "Player" LEDs.

### Lesson 2.1: Why External LEDs?

**Read:**
The built-in LED on pin 13 is convenient, but real projects need external components. You'll add LEDs, buttons, sensors, and more. This requires understanding basic circuits.

An LED (Light Emitting Diode) needs:
1. Current flowing in the right direction (anode to cathode)
2. A resistor to limit current (or the LED burns out)
3. A voltage source (the Arduino pin)

A typical circuit: Pin → Resistor → LED → Ground. The resistor value (often 220Ω) limits current to safe levels (~10-20mA).

**Explore:** Interactive circuit builder. Place LED and resistor, see current flow animation. Try without resistor — LED "burns out" (simulation shows warning).

**Predict:** You connect an LED directly from pin 7 to ground, no resistor. What happens?
- A) The LED works normally
- B) The LED might work briefly, then burn out
- C) The LED won't light at all
- **Answer: B** — Without current limiting, the LED draws too much current.

**Exercise:** Wire an external LED
- Use the breadboard view
- Connect pin 7 → 220Ω resistor → LED → GND
- Write code to blink this LED
- **Goal:** External LED blinks with correct timing

**Hardware path:** 
- Insert LED into breadboard (long leg = anode = positive)
- Connect 220Ω resistor between pin 7 and LED anode
- Connect LED cathode (short leg) to GND rail
- Connect GND rail to Arduino GND

---

### Lesson 2.2: Multiple LEDs

**Read:**
Adding more LEDs means more pins. Each LED needs its own current-limiting resistor, but they can share the same ground rail on the breadboard.

For the reaction game, you'll need:
- Yellow LED (pin 5): Countdown indicator
- Red LED (pin 6): "Get ready" signal
- Green LED (pin 7): "GO!" signal (react to this)

Each is wired the same way: pin → resistor → LED → ground.

**Explore:** Breadboard view with three LEDs. Click each pin number to see the current path highlighted.

**Predict:** Three LEDs share a single 220Ω resistor to ground. What happens?
- A) All three light up at equal brightness
- B) Brightness varies depending on how many are on
- C) This is bad design — each LED needs its own resistor
- **Answer: C** — Sharing resistors causes uneven current distribution.

**Exercise:** Traffic light pattern
- Wire three LEDs (pins 5, 6, 7)
- Create a sequence: Yellow on → Red on → Green on
- Each step lasts 1 second
- **Goal:** All three LEDs cycle correctly

**Hardware path:** Wiring diagram showing all three LEDs on breadboard.

---

### Lesson 2.3: LED Direction Matters

**Read:**
LEDs are diodes — current flows in only one direction. The anode (longer leg, no flat edge) connects toward the positive voltage. The cathode (shorter leg, flat edge) connects toward ground.

If you wire an LED backward, it simply won't light. It won't be damaged, but it won't work either. This is a common debugging scenario.

Polarity matters for many components: LEDs, diodes, electrolytic capacitors, some sensors. Always check datasheets.

**Explore:** Flip the LED orientation in the simulator. See current flow stop.

**Predict:** Your LED doesn't light up. The code is correct. What's the most likely hardware issue?
- A) The Arduino is broken
- B) The LED is wired backward
- C) The resistor value is wrong
- **Answer: B** — Reversed polarity is the most common LED issue.

**Exercise:** Debug a circuit
- Pre-wired circuit with reversed LED
- Identify and fix the problem
- **Goal:** LED lights up after correction

---

## Unit 3: Read Inputs

**Goal:** Read button state, understand pull-up resistors, debouncing.  
**Adds to game:** Player reaction button.

### Lesson 3.1: A Pin Can Read, Not Just Write

**Read:**
Pins can be inputs too. `pinMode(pin, INPUT)` configures a pin to read external voltage. `digitalRead(pin)` returns `HIGH` (5V present) or `LOW` (0V / ground).

A button typically connects a pin to ground when pressed. But what about when it's not pressed? The pin is "floating" — not connected to anything — and reads random noise.

**Explore:** Animation showing floating pin reading random HIGH/LOW values.

**Predict:** A pin is configured as INPUT but not connected to anything. What does `digitalRead()` return?
- A) Always LOW
- B) Always HIGH
- C) Unpredictable / random
- **Answer: C** — Floating pins pick up electrical noise.

**Exercise:** Read a floating pin
- Configure pin 2 as INPUT
- Print `digitalRead()` values to Serial
- Observe the random behavior
- **Goal:** See unstable readings

---

### Lesson 3.2: Pull-Up Resistors

**Read:**
To solve the floating pin problem, use a pull-up resistor. It weakly connects the pin to 5V. When the button isn't pressed, the pin reads HIGH. When pressed, the button connects the pin to ground (a strong connection), pulling it LOW.

Arduino has built-in pull-up resistors. Use `pinMode(pin, INPUT_PULLUP)` to enable them. This saves an external resistor.

With INPUT_PULLUP: button pressed = LOW, button released = HIGH. This is "active low" logic — counterintuitive at first, but standard practice.

**Explore:** Circuit animation showing current flow with pull-up: released (HIGH), pressed (current flows to ground, LOW).

**Predict:** With INPUT_PULLUP, what does `digitalRead()` return when the button is pressed?
- A) HIGH
- B) LOW
- C) Depends on the button
- **Answer: B** — Pressing connects to ground, overriding the weak pull-up.

**Exercise:** Stable button reading
- Configure pin 2 as INPUT_PULLUP
- Print the value to Serial
- Press and release the simulated button
- **Goal:** Stable HIGH when released, stable LOW when pressed

**Hardware path:** Wire button between pin 2 and GND. No external resistor needed with INPUT_PULLUP.

---

### Lesson 3.3: Respond to a Press

**Read:**
Now combine input and output: when button pressed, turn LED on.

```c
void loop() {
  if (digitalRead(2) == LOW) {  // Pressed (active low)
    digitalWrite(7, HIGH);       // LED on
  } else {
    digitalWrite(7, LOW);        // LED off
  }
}
```

This polls the button every loop iteration. The LED mirrors the button state instantly. This is the foundation of responsive input handling.

**Explore:** Side-by-side: button state → LED state. Press/release and watch the response.

**Predict:** You want the LED to turn on when the button is pressed. Using INPUT_PULLUP, what condition do you check?
- A) `digitalRead(2) == HIGH`
- B) `digitalRead(2) == LOW`
- C) `digitalRead(2) == PRESSED`
- **Answer: B** — Active low: pressed = LOW.

**Exercise:** Button-controlled LED
- Button on pin 2 (INPUT_PULLUP)
- LED on pin 7
- LED on while button pressed
- **Goal:** LED follows button state

---

### Lesson 3.4: Debouncing

**Read:**
Mechanical buttons don't switch cleanly. When pressed, the metal contacts bounce, causing rapid on-off-on-off transitions for a few milliseconds. If you're counting presses, one physical press might register as 5-10 presses.

Debouncing waits for the signal to stabilize. A simple approach: when you see a change, wait 50ms, then read again. If it's still changed, accept it.

**Explore:** Oscilloscope view of button press showing bounce. Toggle debouncing to see clean vs. noisy signal.

**Predict:** Without debouncing, pressing a button once might count as:
- A) Exactly one press
- B) Multiple presses
- C) Zero presses
- **Answer: B** — Bounce causes multiple transitions.

**Exercise:** Count button presses
- Implement debouncing (50ms delay after detecting change)
- Display press count on Serial
- **Goal:** Each physical press increments count by exactly 1

---

## Unit 4: Observe and Debug

**Goal:** Use Serial communication to see internal program state.  
**Adds to game:** Display reaction time in milliseconds.

### Lesson 4.1: Serial Communication Basics

**Read:**
Your Arduino can send text to your computer over USB. This is called Serial communication. It's the most basic debugging tool — print values to understand what your program is doing.

```c
void setup() {
  Serial.begin(9600);  // Start serial at 9600 baud
  Serial.println("Hello from Arduino!");
}
```

`Serial.begin()` initializes communication at a specific speed (baud rate). `Serial.println()` sends a line of text. The Arduino IDE's Serial Monitor displays these messages.

**Explore:** Watch bytes travel from Arduino to computer in animated visualization.

**Predict:** You call `Serial.println()` but see nothing in the Serial Monitor. What did you likely forget?
- A) `pinMode()` for the serial pins
- B) `Serial.begin()` in setup
- C) Nothing, Serial works automatically
- **Answer: B** — Must initialize with `Serial.begin()`.

**Exercise:** Hello Arduino
- Initialize Serial at 9600 baud
- Print "Hello from Arduino!" once
- **Goal:** Message appears in output panel

---

### Lesson 4.2: Printing Variables

**Read:**
Printing static text isn't very useful. The power is in printing variables — seeing your program's state.

```c
int count = 0;

void loop() {
  count++;
  Serial.print("Count: ");
  Serial.println(count);
  delay(1000);
}
```

`Serial.print()` prints without newline. `Serial.println()` adds a newline. You can print integers, floats, and strings.

**Explore:** Watch variable values appear in real-time as the program runs.

**Predict:** What's the difference between `Serial.print()` and `Serial.println()`?
- A) `print` is faster
- B) `println` adds a newline at the end
- C) `print` only works with numbers
- **Answer: B** — `println` adds newline.

**Exercise:** Print button state
- Print "Pressed" or "Released" based on button state
- Only print when state changes (not every loop)
- **Goal:** See clean state change log

---

### Lesson 4.3: Timing with millis()

**Read:**
`millis()` returns the number of milliseconds since the Arduino started. It's a free-running counter that never stops.

```c
unsigned long startTime = millis();
// ... do something ...
unsigned long elapsed = millis() - startTime;
Serial.print("Took: ");
Serial.print(elapsed);
Serial.println(" ms");
```

This is how you measure time without blocking. Unlike `delay()`, calling `millis()` doesn't pause anything.

**Explore:** Timeline showing `millis()` incrementing in real-time.

**Predict:** You call `millis()` twice, 500ms apart. The second value should be:
- A) The same as the first
- B) About 500 more than the first
- C) Reset to 0
- **Answer: B** — `millis()` continuously counts up.

**Exercise:** Measure reaction time
- Record `millis()` when LED turns green
- Record `millis()` when button pressed
- Print the difference
- **Goal:** Display reaction time in milliseconds

**Hardware path:** Same wiring. Serial appears in Arduino IDE's Serial Monitor.

---

## Unit 5: Make It Responsive

**Goal:** Replace blocking `delay()` with non-blocking timing using `millis()`.  
**Adds to game:** Accurate timing that doesn't miss button presses.  
**Key concept:** State machines.

### Lesson 5.1: Why delay() is a Problem

**Read:**
`delay(1000)` stops everything for 1 second. Your code doesn't run. If a button is pressed during the delay, you miss it.

```c
void loop() {
  digitalWrite(LED, HIGH);
  delay(500);              // Can't read button here!
  digitalWrite(LED, LOW);
  delay(500);              // Or here!
  if (digitalRead(BUTTON) == LOW) {  // Might miss short presses
    // ...
  }
}
```

For a reaction game, this is fatal. The player might press the button while you're in a `delay()`, and you'd never know.

**Explore:** Animation showing button press during delay() — the press is completely missed.

**Predict:** A sketch uses `delay(2000)` for a 2-second pause. During this time:
- A) Button presses are recorded for later
- B) Button presses are completely missed
- C) Button presses cause an interrupt
- **Answer: B** — `delay()` blocks everything.

**Exercise:** Demonstrate the problem
- Blink LED with 2-second period using delay()
- Try to detect button presses
- Observe missed presses
- **Goal:** See button presses getting lost

---

### Lesson 5.2: Non-Blocking Timing

**Read:**
Instead of blocking, check if enough time has passed:

```c
unsigned long previousMillis = 0;
const long interval = 500;

void loop() {
  unsigned long currentMillis = millis();
  
  if (currentMillis - previousMillis >= interval) {
    previousMillis = currentMillis;
    // Toggle LED
    ledState = !ledState;
    digitalWrite(LED, ledState);
  }
  
  // Can do other things here - this runs every loop!
  if (digitalRead(BUTTON) == LOW) {
    // Handle button - never missed!
  }
}
```

The loop runs thousands of times per second. Each iteration checks "has enough time passed?" If yes, do the timed action. Either way, continue to other tasks.

**Explore:** Side-by-side comparison: blocking (misses button) vs non-blocking (catches button).

**Predict:** With non-blocking timing, how often does the button check run?
- A) Once per second
- B) Only when the LED changes
- C) Thousands of times per second
- **Answer: C** — The loop runs continuously, checking everything each time.

**Exercise:** Non-blocking blink + button
- Blink LED without delay()
- Respond to button presses
- **Goal:** Button presses never missed, LED keeps blinking

---

### Lesson 5.3: State Machines

**Read:**
Complex behavior needs organized code. A state machine divides your program into distinct states, with clear transitions between them.

For the reaction game:
```
IDLE → COUNTDOWN → WAITING → TIMING → RESULT
  ↑                                       │
  └───────────────────────────────────────┘
```

Each state has specific behavior. Transitions happen on events (button press, timeout). This makes code readable and debuggable.

```c
enum State { IDLE, COUNTDOWN, WAITING, TIMING, RESULT };
State currentState = IDLE;

void loop() {
  switch (currentState) {
    case IDLE:
      // Wait for start button
      if (buttonPressed) currentState = COUNTDOWN;
      break;
    case COUNTDOWN:
      // Show countdown, then transition
      // ...
      break;
    // ... other states
  }
}
```

**Explore:** Interactive state diagram. Click states to see what code runs. Click transitions to see what triggers them.

**Predict:** In a state machine, when should you transition from COUNTDOWN to WAITING?
- A) Immediately
- B) When countdown timer expires
- C) When button is pressed
- **Answer: B** — Transitions are triggered by specific events.

**Exercise:** Implement game states
- Create IDLE → COUNTDOWN → WAITING states
- Proper non-blocking timing for countdown
- **Goal:** State machine with correct transitions

---

## Unit 6: Read Analog Signals

**Goal:** Use the ADC to read a potentiometer.  
**Adds to game:** Difficulty knob controlling random delay range.

### Lesson 6.1: Analog vs Digital

**Read:**
Digital pins read HIGH or LOW — two states. Analog pins read a range of voltages using an Analog-to-Digital Converter (ADC).

The Uno's ADC converts 0-5V into a number from 0-1023 (10 bits of resolution). `analogRead(A0)` returns this value. A potentiometer (variable resistor) is perfect for creating adjustable voltages.

**Explore:** Turn a virtual potentiometer, watch the voltage and ADC value change.

**Predict:** A potentiometer is turned halfway. What does `analogRead()` return?
- A) About 2.5
- B) About 512
- C) Either HIGH or LOW
- **Answer: B** — Halfway in a 0-1023 range ≈ 512.

**Exercise:** Read potentiometer
- Connect potentiometer to A0
- Print the value to Serial
- Turn the knob and observe changes
- **Goal:** Values range smoothly from 0 to 1023

**Hardware path:** Potentiometer has 3 pins: outer pins to 5V and GND, middle pin to A0.

---

### Lesson 6.2: Mapping Values

**Read:**
Raw ADC values (0-1023) aren't always useful. The `map()` function converts one range to another:

```c
int raw = analogRead(A0);  // 0-1023
int difficulty = map(raw, 0, 1023, 1, 10);  // 1-10
```

For the reaction game, map the potentiometer to a difficulty range that affects the random delay before "GO!".

**Explore:** Interactive mapper. Adjust input range and output range, see transformation.

**Predict:** `map(512, 0, 1023, 0, 100)` returns approximately:
- A) 50
- B) 512
- C) 100
- **Answer: A** — 512 is about half of 1023, so maps to half of 100.

**Exercise:** Difficulty control
- Read potentiometer
- Map to delay range (1000-5000 ms)
- Use as random delay in game
- **Goal:** Potentiometer controls wait time before "GO!"

---

## Unit 7: Control Outputs with PWM

**Goal:** Create variable brightness using PWM.  
**Adds to game:** Victory LED fade effect.

### Lesson 7.1: Pulse Width Modulation

**Read:**
Digital pins are either fully on or fully off. So how do you create "50% brightness"? By switching very fast.

PWM (Pulse Width Modulation) rapidly toggles the pin. If it's HIGH 50% of the time, the LED appears half as bright. If HIGH 25% of the time, dimmer still. This "duty cycle" controls the apparent brightness.

Arduino's `analogWrite(pin, value)` does PWM automatically. The value is 0-255 (0 = off, 255 = full on, 127 ≈ 50%). Only certain pins support PWM — on the Uno, pins 3, 5, 6, 9, 10, 11.

**Explore:** PWM waveform visualization. Adjust duty cycle, see the waveform and resulting LED brightness.

**Predict:** `analogWrite(9, 64)` produces what duty cycle?
- A) 64%
- B) 25% (64/255)
- C) 64 Hz
- **Answer: B** — 64 is about 1/4 of 255.

**Exercise:** LED dimmer
- Use potentiometer to control LED brightness
- Read analog input, write PWM output
- **Goal:** LED brightness follows potentiometer position

**Hardware path:** LED on a PWM pin (e.g., pin 9). Same wiring as before.

---

### Lesson 7.2: Smooth Fading

**Read:**
To fade an LED smoothly, gradually change the PWM value over time:

```c
for (int brightness = 0; brightness <= 255; brightness++) {
  analogWrite(LED, brightness);
  delay(10);  // 10ms per step = 2.55 seconds total fade
}
```

This creates a smooth ramp from off to full brightness. Reverse it for fade-out. Combine with non-blocking timing for fades that don't block other code.

**Explore:** Fade animation with adjustable speed and direction.

**Predict:** A fade-in loop goes from 0 to 255 with 5ms per step. How long is the total fade?
- A) 255ms
- B) About 1.3 seconds (255 × 5ms)
- C) 5 seconds
- **Answer: B** — 255 steps × 5ms each = 1275ms ≈ 1.3s.

**Exercise:** Victory fade
- When player wins, fade green LED in
- Use non-blocking timing
- **Goal:** Smooth fade without blocking button reads

---

## Unit 8: Handle Asynchronous Events

**Goal:** Use hardware interrupts for precise timing.  
**Adds to game:** Microsecond-accurate reaction measurement.

### Lesson 8.1: The Problem with Polling

**Read:**
Polling (checking the button in loop()) works, but has limitations:
1. If your loop is slow, you might miss brief presses
2. You can't measure the exact moment of a press

For precise reaction timing, we need to know the exact microsecond the button was pressed — not "sometime during this loop iteration."

**Explore:** Comparison: polling with slow loop vs. fast loop. See how precision varies.

**Predict:** Your loop takes 10ms to execute. A button press lasting 5ms:
- A) Will always be detected
- B) Might be missed entirely
- C) Will be detected but timing is imprecise
- **Answer: B** — If the press ends before the next `digitalRead()`, it's missed.

**Exercise:** Demonstrate polling limits
- Add artificial delay to loop
- Try to measure reaction time
- Observe imprecision
- **Goal:** See timing variation of ±10ms or more

---

### Lesson 8.2: Interrupts

**Read:**
An interrupt pauses your code immediately when an event occurs. The hardware watches the pin; when it changes, your Interrupt Service Routine (ISR) runs instantly.

```c
volatile unsigned long pressTime = 0;

void setup() {
  attachInterrupt(digitalPinToInterrupt(2), buttonISR, FALLING);
}

void buttonISR() {
  pressTime = micros();  // Captured instantly!
}
```

The `volatile` keyword tells the compiler this variable can change outside normal flow. The ISR should be short — just capture data, process it in loop().

**Explore:** Timeline showing: main code running → interrupt fires → ISR runs → main code resumes.

**Predict:** An ISR should be:
- A) Long and comprehensive, handling everything
- B) Short and fast, just capturing essential data
- C) Avoided entirely, polling is better
- **Answer: B** — ISRs should be minimal; long ISRs cause problems.

**Exercise:** Precise reaction timing
- Use interrupt to capture button press time
- Calculate reaction time in microseconds
- **Goal:** Timing precision under 100 microseconds

**Hardware path:** Same wiring. Interrupts work identically on real hardware.

---

## Unit 9: Talk to Another Device

**Goal:** Send and receive serial commands.  
**Adds to game:** PC can send "start" command, receive scores.

### Lesson 9.1: Serial is Bidirectional

**Read:**
Serial isn't just for printing. You can receive data too. `Serial.available()` tells you if bytes are waiting. `Serial.read()` retrieves one byte.

```c
void loop() {
  if (Serial.available() > 0) {
    char command = Serial.read();
    if (command == 's') {
      startGame();
    }
  }
}
```

This is a simple command protocol: send 's' to start, 'r' to reset, etc.

**Explore:** Two-way communication visualization. Send commands from simulated "PC", see responses.

**Predict:** `Serial.available()` returns 0. What does this mean?
- A) Serial is not initialized
- B) No bytes have been received
- C) The buffer is full
- **Answer: B** — No data waiting to be read.

**Exercise:** Command interface
- 's' starts the game
- 'r' resets high score
- Send scores back to PC
- **Goal:** Bidirectional communication working

---

### Lesson 9.2: Parsing Numbers

**Read:**
Sending text is easy. Receiving numbers requires parsing. `Serial.parseInt()` reads digits and converts to an integer:

```c
if (Serial.available() > 0) {
  int value = Serial.parseInt();
  Serial.print("Received: ");
  Serial.println(value);
}
```

You can build simple protocols: "SET_DIFFICULTY:7" or just send raw numbers.

**Explore:** Watch text arrive byte-by-byte, then get parsed into a number.

**Predict:** You send "123" over serial and call `Serial.parseInt()`. It returns:
- A) The character '1'
- B) The number 123
- C) Three separate calls needed
- **Answer: B** — `parseInt()` parses the complete number.

**Exercise:** Set difficulty remotely
- PC sends a number 1-10
- Arduino sets difficulty level
- Arduino confirms the new setting
- **Goal:** Remote configuration working

---

## Unit 10: Store Data Across Resets

**Goal:** Use EEPROM to persist the high score.  
**Adds to game:** High score survives power off.

### Lesson 10.1: Volatile vs Non-Volatile Memory

**Read:**
Variables live in RAM (SRAM on Arduino). RAM is fast but volatile — it loses everything when power is removed.

EEPROM is non-volatile. It's slower and has limited write cycles (100,000 per cell), but data persists forever. Perfect for settings and high scores.

```c
#include <EEPROM.h>

int highScore = EEPROM.read(0);  // Load on startup
// ...
EEPROM.write(0, newHighScore);   // Save when needed
```

**Explore:** Comparison: restart with RAM (data gone) vs EEPROM (data preserved).

**Predict:** You store a high score in a regular variable. After power cycling:
- A) The score is preserved
- B) The score resets to 0 or garbage
- C) The score is backed up automatically
- **Answer: B** — RAM is volatile, loses data on power loss.

**Exercise:** Persist high score
- Load high score from EEPROM on startup
- Save new high score when beaten
- Verify it survives a reset
- **Goal:** High score persists across simulated resets

---

### Lesson 10.2: EEPROM Considerations

**Read:**
EEPROM has quirks:
1. Limited writes (100,000) — don't write every loop iteration
2. Single bytes — `EEPROM.write()` stores 0-255. For larger values, use `EEPROM.put()` which handles any type
3. Fresh EEPROM reads as 255 (all bits set) — check for this on first run

```c
int storedScore;
EEPROM.get(0, storedScore);
if (storedScore == 0xFFFF) {  // Fresh EEPROM
  storedScore = 0;
}
```

**Explore:** EEPROM cell visualization showing write cycles, byte storage, fresh vs used cells.

**Predict:** A fresh EEPROM cell reads as:
- A) 0
- B) 255 (0xFF)
- C) Random
- **Answer: B** — Erased EEPROM has all bits set to 1.

**Exercise:** Robust high score storage
- Handle first-run case (fresh EEPROM)
- Store 16-bit high score (not just 0-255)
- Write only when score changes
- **Goal:** Proper EEPROM usage

**Hardware path:** EEPROM is built into the ATmega328P. Same code, real persistence.

---

## Unit 11: Final Project

**Goal:** Complete the reaction time game with all features.

### Lesson 11.1: Integration

**Read:**
You now have all the pieces:
- LEDs for countdown and signals
- Button for player input
- Non-blocking timing for responsiveness
- Interrupts for precision
- Serial for PC communication
- Analog for difficulty control
- EEPROM for high score

Time to put them all together into a polished game.

**Exercise:** Complete reaction game
- Full state machine (IDLE → COUNTDOWN → WAITING → TIMING → RESULT)
- Random delay based on difficulty pot
- Precise interrupt-based reaction measurement
- Serial reporting of times
- Persistent high score
- **Goal:** Fully functional game

---

### Lesson 11.2: Two-Player Mode

**Read:**
Extend your game: add a second button for player 2. Both players wait for the signal, fastest reaction wins.

This requires:
- Two buttons, two interrupts
- Detecting who pressed first
- Displaying both times
- Declaring a winner

**Exercise:** Two-player extension
- Add second button
- Track both reaction times
- Declare winner
- **Goal:** Competitive two-player game

**Hardware path:** Add second button on pin 3. Full wiring diagram for complete game.

---

### Lesson 11.3: Polish and Edge Cases

**Read:**
A robust program handles edge cases:
- What if someone presses before "GO"? (False start)
- What if no one presses within 10 seconds? (Timeout)
- What if the button is held down during countdown?

Good embedded code anticipates problems.

**Exercise:** Add robustness
- Detect and penalize false starts
- Add timeout handling
- Handle held buttons
- **Goal:** Game handles all edge cases gracefully

---

## Unit 12: Behind the Curtain

**Goal:** See what Arduino abstractions hide, prepare for STM32.

### Lesson 12.1: What digitalWrite Really Does

**Read:**
`digitalWrite(13, HIGH)` is friendly, but slow. It:
1. Looks up which port and bit the pin belongs to
2. Disables interrupts for safety
3. Reads the current port register
4. Sets or clears the appropriate bit
5. Writes the register back
6. Re-enables interrupts

You can do this directly:
```c
PORTB |= (1 << 5);   // Set bit 5 of PORTB (pin 13) HIGH
PORTB &= ~(1 << 5);  // Set it LOW
```

This is 10-50x faster. STM32 programming is all direct register access.

**Explore:** Side-by-side: Arduino code vs register code vs assembly output.

**Predict:** Direct register access is:
- A) Slower but safer
- B) Faster but less portable
- C) Exactly the same as Arduino functions
- **Answer: B** — Faster, but code is chip-specific.

**Exercise:** Direct register blink
- Replace digitalWrite with direct PORTB writes
- Observe the speed difference
- **Goal:** Working blink using registers only

---

### Lesson 12.2: Preparation for Bare Metal

**Read:**
In the STM32 course, there's no Arduino. You'll:
- Configure clock trees
- Write directly to memory-mapped registers
- Manage interrupt vectors
- Understand startup code

Don't worry — you now understand the concepts. You've done digital I/O, timing, interrupts, serial, ADC, PWM, and storage. STM32 just does these things more explicitly.

**Explore:** Preview of STM32 register map. Same concepts, different interface.

**Exercise:** None — this is a bridge lesson.

---

# Course 2: STM32 Bare-Metal

**Big Project:** Audio Sampler  
**Hardware Cost:** ~$30 (STM32F407 Discovery)  
**Prerequisites:** Arduino Fundamentals  
**Board:** STM32F407VG (Discovery board)

## Bill of Materials

| Part | Qty | Purpose |
|------|-----|---------|
| STM32F407G-DISC1 | 1 | Main board (has onboard mic + audio out) |
| Micro USB cable | 1 | Programming + audio streaming |
| Headphones or speaker | 1 | Audio output |
| SD card module (optional) | 1 | Store longer recordings |

---

## Unit 0: Why Bare Metal?

**Goal:** Understand the value of programming without frameworks.

### Lesson 0.1: What Arduino Hides

**Read:**
Arduino is powerful because it's simple. But simplicity hides complexity — and limits control.

When you need:
- Precise timing (sub-microsecond)
- Efficient power consumption
- Maximum peripheral performance
- Understanding of what's really happening

...you need bare metal. This means writing directly to the chip's registers, managing your own clocks, and handling the hardware yourself.

**Explore:** Comparison: Arduino `digitalWrite()` (100+ cycles) vs direct register write (1 cycle).

**Predict:** Bare-metal programming is used in production because:
- A) It's easier than Arduino
- B) It gives maximum control and efficiency
- C) Arduino isn't allowed in commercial products
- **Answer: B** — Control and efficiency matter in real products.

---

### Lesson 0.2: Meet the STM32F407

**Read:**
The STM32F407 is vastly more powerful than the ATmega328P:

| Spec | ATmega328P | STM32F407 |
|------|------------|-----------|
| Clock | 16 MHz | 168 MHz |
| Flash | 32 KB | 1 MB |
| RAM | 2 KB | 192 KB |
| ADC | 10-bit, 6 ch | 12-bit, 16 ch |
| Timers | 3 | 14 |
| DMA | None | 2 controllers, 16 streams |

The Discovery board also has an onboard microphone and audio DAC — perfect for our audio sampler project.

**Explore:** Interactive STM32F407 block diagram. Click peripherals to see capabilities.

---

### Lesson 0.3: What You'll Build

**Read:**
You'll build an audio sampler from scratch:
- Sample audio from the onboard microphone
- Use DMA so the CPU doesn't have to copy every sample
- Store samples in RAM (and optionally SD card)
- Play back through the onboard DAC
- Add controls: record button, play button, loop mode

No libraries, no HAL — just your code and the reference manual.

**Explore:** Demo of the final project: record → playback → loop.

---

## Unit 1: First Bare-Metal Blink

**Goal:** Set up a minimal bare-metal project, blink an LED.

### Lesson 1.1: No More Setup() and Loop()

**Read:**
In bare metal, you write `main()` directly. But before `main()` runs, startup code must:
1. Set up the stack pointer
2. Initialize RAM (.data and .bss sections)
3. Call main()

The STM32F407 starts in a reset handler. We provide minimal startup code — you'll understand it fully in Unit 12.

```c
int main(void) {
    // Your code starts here
    while (1) {
        // Infinite loop — like Arduino's loop()
    }
}
```

**Explore:** Comparison: Arduino hidden startup vs bare-metal explicit startup.

**Predict:** In bare metal, what happens if `main()` returns?
- A) The program restarts
- B) Undefined behavior — likely a crash or hang
- C) The OS takes over
- **Answer: B** — There's no OS to return to. Main should never exit.

**Exercise:** Minimal main
- Write a main() with infinite loop
- Build and run on simulator
- **Goal:** Program runs without crashing

---

### Lesson 1.2: Enable the GPIO Clock

**Read:**
Unlike Arduino, STM32 peripherals are disabled by default to save power. Before using GPIO port D (where our LED is), we must enable its clock:

```c
RCC->AHB1ENR |= RCC_AHB1ENR_GPIODEN;  // Enable GPIOD clock
```

RCC is the Reset and Clock Control peripheral. It manages which parts of the chip are powered and clocked.

**Explore:** Clock tree visualization. See GPIOD go from "off" to "on".

**Predict:** You try to write to GPIOD registers without enabling the clock. What happens?
- A) It works, just slower
- B) The write is ignored — the peripheral isn't powered
- C) The chip crashes
- **Answer: B** — Writes to unpowered peripherals are ignored.

**Exercise:** Enable GPIO clock
- Enable GPIOD clock via RCC
- Read back the register to verify
- **Goal:** Clock enabled successfully

---

### Lesson 1.3: Configure the Pin

**Read:**
Each GPIO pin has multiple configuration registers:
- MODER: Mode (input, output, alternate function, analog)
- OTYPER: Output type (push-pull, open-drain)
- OSPEEDR: Output speed
- PUPDR: Pull-up/pull-down

For LED output, we need:
```c
GPIOD->MODER |= (1 << 24);  // PD12 as output (MODER12 = 01)
```

The Discovery board has LEDs on PD12, PD13, PD14, PD15 (green, orange, red, blue).

**Explore:** Register map visualization. See bits change as you configure the pin.

**Predict:** GPIO MODER register value "01" for a pin means:
- A) Input mode
- B) General purpose output
- C) Alternate function
- **Answer: B** — 00=input, 01=output, 10=alt func, 11=analog.

**Exercise:** Configure LED pin
- Set PD12 as push-pull output
- **Goal:** Pin configured correctly

---

### Lesson 1.4: Toggle the LED

**Read:**
To set or clear a GPIO pin:
```c
GPIOD->ODR |= (1 << 12);   // Set PD12 HIGH
GPIOD->ODR &= ~(1 << 12);  // Set PD12 LOW
```

Or use the atomic bit set/reset register:
```c
GPIOD->BSRR = (1 << 12);        // Set HIGH (atomic)
GPIOD->BSRR = (1 << 28);        // Set LOW (atomic, using upper 16 bits)
```

For blinking, we need a delay. Without timers yet, we'll use a crude busy loop:
```c
for (volatile int i = 0; i < 1000000; i++);
```

**Explore:** Watch ODR register bits change as the LED toggles.

**Exercise:** Bare-metal blink
- Blink the green LED (PD12)
- Use busy-wait delay
- **Goal:** LED blinks visibly

**Hardware path:** LEDs are built into Discovery board. Connect USB and flash.

---

## Unit 2: The Clock Tree

[Continue with detailed lessons for clock configuration...]

## Unit 3: GPIO Registers

[Detailed lessons on MODER, OTYPER, OSPEEDR, PUPDR, IDR, ODR, BSRR...]

## Unit 4: Interrupts & NVIC

[EXTI configuration, NVIC enable, interrupt handlers, priorities...]

## Unit 5: Timers

[TIM2-TIM5 configuration, prescaler, auto-reload, output compare...]

## Unit 6: ADC

[ADC configuration, channels, sampling time, continuous mode...]

## Unit 7: DMA

[DMA streams, channels, circular mode, interrupts...]

## Unit 8: DAC

[DAC configuration, triggering, DMA to DAC...]

## Unit 9: Double Buffering

[Ping-pong buffers, half-transfer interrupts...]

## Unit 10: Low Power

[Sleep modes, WFI, wake sources...]

## Unit 11: Debugging

[GDB with Renode, breakpoints, watchpoints, register inspection...]

## Unit 12: Startup & Linker Scripts

[Vector table, reset handler, .data/.bss initialization, linker script basics...]

## Final Project: Complete Audio Sampler

[Full integration of all units into working audio sampler...]

---

# Course 3: Zephyr RTOS

**Big Project:** Flight Controller (Bench)  
**Hardware Cost:** ~$35  
**Prerequisites:** STM32 Bare-Metal  
**Board:** STM32F446 or similar

## Bill of Materials

| Part | Qty | Purpose |
|------|-----|---------|
| Nucleo-F446RE | 1 | Main board |
| MPU6050 module | 1 | 6-axis IMU (I2C) |
| HM-10 BLE module | 1 | Wireless control |
| LEDs (4 colors) | 4 | Motor visualization |
| 220Ω resistors | 4 | LED current limiting |
| Breadboard + wires | 1 | Connections |
| Servo motors (optional) | 2 | Control surface visualization |

---

## Unit 0: Why RTOS?

**Goal:** Understand when and why to use a real-time operating system.

### Lesson 0.1: The Limits of Bare Metal

**Read:**
Bare metal works great until your program gets complex. Imagine a flight controller:
- Read IMU at 1000 Hz
- Run control loop at 500 Hz
- Send telemetry at 10 Hz
- Handle BLE commands
- Log data to storage

In bare metal, you juggle all of this in one loop. Every piece of code must be non-blocking. Adding features becomes increasingly fragile.

An RTOS lets you write separate "threads" for each task. The OS handles scheduling.

**Explore:** Bare metal spaghetti vs RTOS clean separation visualization.

**Predict:** An RTOS is beneficial when:
- A) You have a simple single-task program
- B) You have multiple concurrent tasks with different timing needs
- C) You want the slowest possible code
- **Answer: B** — RTOS shines with concurrent, time-sensitive tasks.

---

### Lesson 0.2: Why Zephyr?

**Read:**
Zephyr is a modern, open-source RTOS backed by the Linux Foundation. It's used in:
- Wearables (Google, Fitbit)
- Smart home (Nordic, Silicon Labs)
- Industrial IoT
- Drones and robotics

Features:
- Extensive hardware support
- Networking, Bluetooth, USB
- Device driver model
- Power management
- Active community

**Explore:** Zephyr architecture diagram: kernel, device drivers, subsystems.

---

### Lesson 0.3: What You'll Build

**Read:**
You'll build a flight controller for a quadcopter — without the actual flying:
- Read accelerometer and gyroscope (IMU) via I2C
- Compute attitude (roll, pitch, yaw) using sensor fusion
- Run a PID control loop
- Output PWM to LEDs (representing motors)
- Receive commands via BLE
- Use threads to separate concerns

This covers all major RTOS concepts while producing something impressive.

**Explore:** Final project demo: tilt IMU, watch "motor" LEDs respond, send BLE commands.

---

## Unit 1: First Zephyr App

[prj.conf, CMakeLists.txt, main.c, printk, basic build...]

## Unit 2: Threads

[k_thread_create, thread entry points, priorities, parameters...]

## Unit 3: Scheduling

[Priority-based scheduling, preemption, time slicing, cooperative vs preemptive...]

## Unit 4: Synchronization

[k_mutex, k_sem, priority inversion, common pitfalls...]

## Unit 5: Message Queues

[k_msgq, k_queue, producer/consumer patterns...]

## Unit 6: Kernel Timing

[k_sleep, k_timer, work queues, timing precision...]

## Unit 7: I2C & IMU

[Device tree I2C, MPU6050 driver, reading accelerometer/gyroscope...]

## Unit 8: Sensor Fusion

[Complementary filter, angle estimation, noise handling...]

## Unit 9: PID Control

[Proportional, integral, derivative, tuning, real-time requirements...]

## Unit 10: PWM Output

[Device tree PWM, motor control abstraction...]

## Unit 11: BLE

[Zephyr BLE stack, services, characteristics, mobile app integration...]

## Unit 12: Logging & Shell

[Zephyr logging, shell subsystem, runtime tuning...]

## Final Project: Complete Flight Controller

[Full integration, bench testing, visualization, BLE control panel...]

---

# Appendix: Hardware Path Quick Reference

## Arduino Setup

1. Install Arduino IDE
2. Connect Uno via USB
3. Select board and port
4. Click Upload

## STM32 Setup

1. Install STM32CubeProgrammer
2. Connect Discovery via USB (ST-Link)
3. Build with arm-none-eabi-gcc
4. Flash .elf or .bin file

## Zephyr Setup

1. Install Zephyr SDK and west
2. Create project with west init
3. Build: `west build -b nucleo_f446re`
4. Flash: `west flash`

---

# Appendix: Recommended Additional Resources

## Books
- "Making Embedded Systems" by Elecia White
- "The Definitive Guide to ARM Cortex-M3 and Cortex-M4" by Joseph Yiu
- "Embedded Systems with ARM Cortex-M Microcontrollers" by Yifeng Zhu

## Online
- STM32 Reference Manuals (official, free)
- Zephyr Documentation (docs.zephyrproject.org)
- EEVBlog (electronics YouTube)
- Embedded.fm (podcast)

## Datasheets
- ATmega328P datasheet
- STM32F407 reference manual
- STM32F407 datasheet
- MPU6050 datasheet
