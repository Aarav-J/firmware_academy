import type { CourseUnit } from '../types';

export const whatIsEmbeddedUnit: CourseUnit = {
  id: 'what-is-embedded',
  title: 'What is embedded?',
  description: 'Meet the tiny computers inside everyday devices and preview the reaction-time game you will build piece by piece.',
  lessons: [
    {
      id: 'computers-you-dont-see',
      title: 'Computers you do not see',
      description: 'Understand what embedded systems are and why microcontrollers matter.',
      durationMinutes: 8,
      steps: [
        {
          id: 'introduction',
          kind: 'read',
          title: 'A computer with one job',
          paragraphs: [
            'You use embedded systems every day without seeing them. A microwave controller, a bike light, a keyboard, a thermostat, a drone flight controller, and a car airbag module all run code on small dedicated computers.',
            'A microcontroller is a complete computer on one chip: processor, memory, and pins that connect to the outside world. Unlike your laptop, it usually runs one firmware program forever. That program reads inputs, makes decisions, and drives outputs.',
            'Firmware Academy is meant to be the embedded textbook plus lab bench you can use before buying parts. You learn the idea, test it in simulation, then build the same thing on real hardware if you have the kit.',
          ],
          takeaway: 'Embedded code is software that directly controls physical signals.',
        },
        {
          id: 'explore',
          kind: 'explore',
          title: 'Output, input, decision, repeat',
          concept: 'execution',
          paragraphs: [
            'Most embedded programs spend their life repeating a small loop: read the world, update internal state, then drive outputs. Arduino makes that loop explicit with setup() and loop().',
            'This model is simple on purpose. Later you will see the same idea with interrupts, hardware timers, DMA, and an RTOS scheduler.',
          ],
          instruction: 'Step through the model and watch how setup runs once, while loop becomes the place where the device keeps reacting.',
        },
        {
          id: 'predict',
          kind: 'predict',
          title: 'What makes a system embedded?',
          prompt: 'A digital kitchen timer reads button presses, counts time, and drives a display and buzzer. What property makes this an embedded system rather than a general-purpose computer?',
          options: [
            { id: 'small', label: 'It is physically small.' },
            { id: 'dedicated', label: 'It runs one fixed program dedicated to a specific task.' },
            { id: 'cheap', label: 'It costs less than a laptop.' },
          ],
          answerId: 'dedicated',
          explanation: 'Size and cost vary — some embedded systems are large and expensive. The defining trait is a fixed, dedicated program that controls specific hardware. A kitchen timer does not run user-installed apps or a general-purpose OS; it does one job forever.',
        },
      ],
    },
    {
      id: 'the-game-you-will-build',
      title: 'The game you will build',
      description: 'Preview the reaction-time game that ties the Arduino course together.',
      durationMinutes: 8,
      steps: [
        {
          id: 'introduction',
          kind: 'read',
          title: 'One course, one growing project',
          paragraphs: [
            'The Arduino course builds toward a reaction-time game. At first it is just one LED. Then you add external LEDs, a button, serial output, non-blocking timing, a difficulty knob, PWM feedback, interrupts, commands from the computer, and a high score that survives reset.',
            'Each unit has its own mini-lab, but the concepts stack into one bigger device. This keeps the lessons practical: every new idea earns its place because it makes the game more real.',
            'You can finish the whole path in simulation. If you have the parts, use the Hardware tab to wire the same circuit and flash the same sketch to a real Arduino Uno.',
          ],
          takeaway: 'Each unit adds a real capability — outputs, inputs, timing, communication — that stacks into the final reaction-time game.',
        },
        {
          id: 'explore',
          kind: 'explore',
          title: 'Read the game as states',
          concept: 'state-machine',
          paragraphs: [
            'A reaction game is naturally a state machine: idle, countdown, waiting for the go signal, timing the player, showing the result, then returning to idle.',
            'You do not need to implement the full state machine yet. For now, notice that each state has a job and each transition has a reason.',
          ],
          instruction: 'Step through the states and imagine which hardware signal causes each transition.',
        },
        {
          id: 'predict',
          kind: 'predict',
          title: 'Why not start with the full game?',
          prompt: 'Why does the course build the reaction game one piece at a time instead of dropping the final code on you immediately?',
          options: [
            { id: 'typing', label: 'Because typing more code is the main skill.' },
            { id: 'stack', label: 'Because each feature depends on concepts you need to understand and test first.' },
            { id: 'secret', label: 'Because the simulator cannot run bigger programs.' },
          ],
          answerId: 'stack',
          explanation: 'The point is to connect mental models to behavior. You learn outputs before multi-LED signals, inputs before reaction buttons, and timing before measuring reactions.',
        },
      ],
    },
  ],
};
