import clc from 'cli-color';

type Colour = (text: string) => string;

const format = (colour: Colour, prefix: string, message: string) =>
  `[${colour(prefix)}] ${message}`;

// An object rather than a class with only static methods: there is nothing to
// instantiate and no state to carry, and a module is already a namespace.
// Lowercase because it is now a value rather than a type -- PascalCase was
// right for the class and is not for this.
export const logger = {
  info(prefix: string, message: string) {
    console.log(format(clc.cyan, prefix, message));
  },

  // Errors go to stderr, not stdout: anything separating the two streams -- a
  // shell redirect, a container runtime, a log collector filtering by stream
  // -- needs them on the error stream to tell them from normal output.
  error(prefix: string, message: string) {
    console.error(format(clc.red, prefix, message));
  },

  success(prefix: string, message: string) {
    console.log(format(clc.green, prefix, message));
  },
};
