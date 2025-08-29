// src/lib/ev3py/generator.js
// Paste the same generate() functions from sb3-to-ev3py.js (remove the CLI).
// Keep: genMain(project, runtime) exported as default.
import gen from './generator-core.js'; // if you split files; or just export default function

export default function generate(projectJSON, { runtime = 'pybricks' } = {}) {
  return gen(projectJSON, runtime);
}
