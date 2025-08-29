#!/usr/bin/env node
/* sb3-to-ev3py.js
   Convert a Scratch/TurboWarp .sb3 project (or JSON) into MicroPython for EV3.

   Usage:
     node sb3-to-ev3py.js project.sb3 --runtime=pybricks --out=program.py
     node sb3-to-ev3py.js project.json --runtime=ev3dev --out=program.py
*/
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function loadProjectSync(file) {
  const buf = fs.readFileSync(file);
  if (file.endsWith('.sb3')) {
    // sb3 is a zip containing project.json; we just support .json for brevity here:
    // If you want .sb3 directly, add unzip logic (e.g., adm-zip).
    throw new Error('For simplicity, export "Project JSON" in TurboWarp and pass the .json here.');
  } else {
    return JSON.parse(buf.toString('utf8'));
  }
}

function escapePyString(s) {
  return JSON.stringify(String(s));
}

function indent(n) {
  return '    '.repeat(n);
}

function genHeader(runtime) {
  if (runtime === 'ev3dev') {
    return [
      'import time',
      'from pixy import PixyCam  # from your pixycamev3 repo on the EV3',
      '# ev3dev imports (example):',
      'from ev3dev2.motor import LargeMotor, OUTPUT_A, OUTPUT_B, SpeedDPS, SpeedPercent',
      'from ev3dev2.led import Leds',
      '',
      'pixy = PixyCam()',
      '',
    ].join('\n');
  } else {
    // default: pybricks
    return [
      'import time',
      'from pixy import PixyCam  # from your pixycamev3 repo on the EV3',
      'from pybricks.hubs import EV3Brick',
      'from pybricks.ev3devices import Motor, ColorSensor, UltrasonicSensor',
      'from pybricks.parameters import Port, Stop, Direction',
      'from pybricks.tools import wait',
      '',
      'brick = EV3Brick()',
      'pixy = PixyCam()',
      '# Example motors (edit to suit your robot):',
      'motorA = Motor(Port.A)',
      'motorB = Motor(Port.B)',
      '',
    ].join('\n');
  }
}

function genFooter(runtime) {
  return '\nif __name__ == "__main__":\n' + indent(1) + 'main()\n';
}

// Convert an input (literal/variable/block reporter) into Python expr
function genInputExpr(blocks, input) {
  if (!input) return '0';
  if (typeof input === 'string') {
    // Input references a block id (reporter)
    return genBlockExpr(blocks, input);
  }
  if (Array.isArray(input)) {
    // Scratch encodes literals as [type, value]
    const [t, v] = input;
    if (t === 4 || t === 6 || t === 7 || t === 8 || t === 9) {
      // number, positive/neg ints, angle, color, etc.
      return String(v);
    }
    // string or variable name
    return escapePyString(v);
  }
  return '0';
}

function genConditionExpr(blocks, blockId) {
  return genInputExpr(blocks, blocks[blockId].inputs.CONDITION?.[1]);
}

function genBlockExpr(blocks, blockId) {
  const b = blocks[blockId];
  const op = b.opcode;

  // Variables reporter
  if (op === 'data_variable') {
    const varName = b.fields.VARIABLE?.[0] || 'var';
    return varName;
  }

  // Operators
  const OP = {
    'operator_lt': (b) => `(${genInputExpr(blocks, b.inputs.OPERAND1?.[1])} < ${genInputExpr(blocks, b.inputs.OPERAND2?.[1])})`,
    'operator_gt': (b) => `(${genInputExpr(blocks, b.inputs.OPERAND1?.[1])} > ${genInputExpr(blocks, b.inputs.OPERAND2?.[1])})`,
    'operator_equals': (b) => `(${genInputExpr(blocks, b.inputs.OPERAND1?.[1])} == ${genInputExpr(blocks, b.inputs.OPERAND2?.[1])})`,
    'operator_add': (b) => `(${genInputExpr(blocks, b.inputs.NUM1?.[1])} + ${genInputExpr(blocks, b.inputs.NUM2?.[1])})`,
    'operator_subtract': (b) => `(${genInputExpr(blocks, b.inputs.NUM1?.[1])} - ${genInputExpr(blocks, b.inputs.NUM2?.[1])})`,
    'operator_multiply': (b) => `(${genInputExpr(blocks, b.inputs.NUM1?.[1])} * ${genInputExpr(blocks, b.inputs.NUM2?.[1])})`,
    'operator_divide': (b) => `(${genInputExpr(blocks, b.inputs.NUM1?.[1])} / ${genInputExpr(blocks, b.inputs.NUM2?.[1])})`,
    'operator_not': (b) => `(not ${genInputExpr(blocks, b.inputs.OPERAND?.[1])})`,
    'operator_and': (b) => `(${genInputExpr(blocks, b.inputs.OPERAND1?.[1])} and ${genInputExpr(blocks, b.inputs.OPERAND2?.[1])})`,
    'operator_or': (b) => `(${genInputExpr(blocks, b.inputs.OPERAND1?.[1])} or ${genInputExpr(blocks, b.inputs.OPERAND2?.[1])})`,
  };
  if (OP[op]) return OP[op](b);

  // Pixy reporters (from our extension opcodes)
  if (op === 'pixy2_numBlocks') return 'pixy.count()';
  if (op === 'pixy2_getNthAttr') {
    const n = genInputExpr(blocks, b.inputs.N?.[1]) || '1';
    const attr = (b.fields.ATTR?.[0] || 'x');
    return `pixy.n_attr(int(${n}), ${escapePyString(attr)})`;
  }
  if (op === 'pixy2_getNthSignature') {
    const n = genInputExpr(blocks, b.inputs.N?.[1]) || '1';
    return `pixy.n_sig(int(${n}))`;
  }
  if (op === 'pixy2_lineAngle') return 'pixy.line_angle()';
  if (op === 'pixy2_lineOffsetX') return 'pixy.line_offset_x()';

  // Unknown reporter → comment + 0
  return '0';
}

function genStatement(blocks, blockId, indentLevel, runtime) {
  const b = blocks[blockId];
  const op = b.opcode;
  const tab = indent(indentLevel);
  let out = [];

  // Variables
  if (op === 'data_setvariableto') {
    const varName = b.fields.VARIABLE?.[0] || 'var';
    const val = genInputExpr(blocks, b.inputs.VALUE?.[1]);
    out.push(`${tab}${varName} = ${val}`);
  } else if (op === 'data_changevariableby') {
    const varName = b.fields.VARIABLE?.[0] || 'var';
    const val = genInputExpr(blocks, b.inputs.VALUE?.[1]);
    out.push(`${tab}${varName} = (${varName} if '${varName}' in globals() else 0) + ${val}`);
  }

  // Control
  else if (op === 'control_wait') {
    const sec = genInputExpr(blocks, b.inputs.DURATION?.[1]) || '0';
    out.push(`${tab}time.sleep(float(${sec}))`);
  } else if (op === 'control_if') {
    const cond = genBlockExpr(blocks, b.inputs.CONDITION?.[1]);
    out.push(`${tab}if ${cond}:`);
    out.push(...genSubstack(blocks, b.inputs.SUBSTACK?.[1], indentLevel + 1, runtime));
  } else if (op === 'control_if_else') {
    const cond = genBlockExpr(blocks, b.inputs.CONDITION?.[1]);
    out.push(`${tab}if ${cond}:`);
    out.push(...genSubstack(blocks, b.inputs.SUBSTACK?.[1], indentLevel + 1, runtime));
    out.push(`${tab}else:`);
    out.push(...genSubstack(blocks, b.inputs.SUBSTACK2?.[1], indentLevel + 1, runtime));
  } else if (op === 'control_repeat') {
    const times = genInputExpr(blocks, b.inputs.TIMES?.[1]) || '0';
    out.push(`${tab}for __i in range(int(${times})):`)
    out.push(...genSubstack(blocks, b.inputs.SUBSTACK?.[1], indentLevel + 1, runtime));
  } else if (op === 'control_forever') {
    out.push(`${tab}while True:`);
    out.push(...genSubstack(blocks, b.inputs.SUBSTACK?.[1], indentLevel + 1, runtime));
  }

  // Pixy command
  else if (op === 'pixy2_selectMode') {
    const mode = (b.fields.MODE?.[0] || 'ccc');
    out.push(`${tab}pixy.set_mode(${escapePyString(mode)})`);
  }

  // EV3 mapping placeholders (add as you go)
  // Example (Pybricks): a custom "run A speed 500" block would compile to motorA.run(500)
  // else if (op === 'ev3_motor_run') {
  //   const port = b.fields.PORT?.[0] || 'A';
  //   const speed = genInputExpr(blocks, b.inputs.SPEED?.[1]) || '500';
  //   out.push(`${tab}motor${port}.run(int(${speed}))`);
  // }

  // Fallback: unknown statement → comment
  else {
    out.push(`${tab}# TODO: unmapped opcode ${op}`);
  }

  // Next
  const next = b.next;
  if (next) out.push(...genStatement(blocks, next, indentLevel, runtime));
  return out;
}

function genSubstack(blocks, firstId, indentLevel, runtime) {
  let out = [];
  let id = firstId;
  while (id) {
    out.push(...genStatement(blocks, id, indentLevel, runtime));
    id = blocks[id]?.next || null;
  }
  return out;
}

function genMain(project, runtime) {
  // Find all top-level green-flag stacks
  const stage = project.targets.find(t => t.isStage);
  const blocks = stage.blocks;

  const hats = Object.keys(blocks).filter(id => blocks[id].opcode === 'event_whenflagclicked');
  let body = [];

  for (const hatId of hats) {
    const first = blocks[hatId].next;
    if (!first) continue;
    body.push(...genSubstack(blocks, first, 1, runtime));
  }

  // Wrap in main()
  return [
    genHeader(runtime),
    'def main():',
    body.length ? body.join('\n') : indent(1) + 'pass',
    genFooter(runtime)
  ].join('\n') + '\n';
}

// CLI
(function mainCLI() {
  if (require.main !== module) return;
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error('Usage: node sb3-to-ev3py.js <project.json> [--runtime=pybricks|ev3dev] [--out=program.py]');
    process.exit(1);
  }
  const file = args[0];
  const runtime = (args.find(a => a.startsWith('--runtime=')) || '--runtime=pybricks').split('=')[1];
  const outPath = (args.find(a => a.startsWith('--out=')) || '--out=program.py').split('=')[1];

  const project = loadProjectSync(file);
  const py = genMain(project, runtime);
  fs.writeFileSync(outPath, py);
  console.log(`Wrote ${outPath}`);
})();

// Export for browser usage (the forked GUI calls EV3PY.generate(projectJSON, {runtime}))
module.exports = {
  generate: genMain
};

/*
5) Extending the generator (EV3 motors/sensors)

Inside sb3-to-ev3py.js, in genStatement(...), add cases for the EV3 blocks you care about. Two approaches:

Map TurboWarp’s built-in EV3 opcodes
Export a small sample project that uses one EV3 block. Open Project JSON, search for "opcode": "..." under that block to see the exact name, then map it.

Or add your own EV3 MicroPython extension with clean opcodes (e.g., ev3mp_run, ev3mp_stop) that you control. That makes the mapping trivial and avoids depending on opaque opcodes.

Example mapping for a custom “run motor A at speed S” block (Pybricks):

else if (op === 'ev3mp_run') {
  const port = (b.fields.PORT?.[0] || 'A');          // e.g., 'A'
  const speed = genInputExpr(blocks, b.inputs.SPEED?.[1]) || '500';
  out.push(`${tab}motor${port}.run(int(${speed}))`);
}


Example mapping for “stop motor A”:

else if (op === 'ev3mp_stop') {
  const port = (b.fields.PORT?.[0] || 'A');
  out.push(`${tab}motor${port}.stop()`);
}


Do the same for sensors (Color/Ultrasonic) as reporters and wire them into conditions.
*/