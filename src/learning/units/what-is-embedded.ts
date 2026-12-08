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
          title: 'Which device is embedded?',
          prompt: 'Which of these is most likely an embedded system?',
          options: [
            { id: 'chair', label: 'A wooden chair.' },
            { id: 'timer', label: 'A digital kitchen timer with buttons and a display.' },
            { id: 'notebook', label: 'A paper notebook.' },
          ],
          answerId: 'timer',
          explanation: 'The kitchen timer reads buttons, counts time, and controls a display or buzzer. That is exactly the kind of one-job computer an embedded system uses.',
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
          takeaway: 'The course is not just a list of APIs. It is a game that becomes more capable as your embedded mental model grows.',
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
