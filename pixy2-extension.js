// pixy2-extension.js
// Scratch 3/TurboWarp extension for Pixy2. Provides reporters for CCC blocks and line features.
// Optional live preview via a local WebSocket bridge at ws://127.0.0.1:8077 (pixy2_bridge.py).
// Also includes tiny "codegen hints" so our Python generator can map opcodes to code.

(function (Scratch) {
  'use strict';
  const Cast = Scratch.Cast;

  class Pixy2Extension {
    constructor(runtime) {
      this.runtime = runtime;

      // Live preview (optional). If no bridge is running, blocks just return 0/empty.
      this._wsURL = 'ws://127.0.0.1:8077';
      this._ws = null;
      this._connected = false;
      this._blocks = [];  // [{sig,x,y,w,h}]
      this._line = null;  // {angle, offsetX, x0,y0,x1,y1}
      this._mode = 'ccc';

      // Try to auto-connect once. If you don't want live preview, comment this out.
      this._connectWS();
    }

    getInfo() {
      return {
        id: 'pixy2',
        name: 'Pixy2 Camera',
        color1: '#5B8CFF',
        color2: '#4472e6',
        docsURI: '',
        blocks: [
          // --- Color Connected Components (blocks/objects) ---
          {
            blockType: Scratch.BlockType.REPORTER,
            opcode: 'numBlocks',
            text: 'Pixy objects count'
          },
          {
            blockType: Scratch.BlockType.REPORTER,
            opcode: 'getNthAttr',
            text: 'Pixy object [N] [ATTR]',
            arguments: {
              N: { type: Scratch.ArgumentType.NUMBER, defaultValue: 1 },
              ATTR: {
                type: Scratch.ArgumentType.STRING,
                menu: 'attrMenu',
                defaultValue: 'x'
              }
            }
          },
          {
            blockType: Scratch.BlockType.REPORTER,
            opcode: 'getNthSignature',
            text: 'Pixy object [N] signature',
            arguments: {
              N: { type: Scratch.ArgumentType.NUMBER, defaultValue: 1 }
            }
          },

          // --- Line Tracking ---
          {
            blockType: Scratch.BlockType.REPORTER,
            opcode: 'lineAngle',
            text: 'Pixy line angle (deg)'
          },
          {
            blockType: Scratch.BlockType.REPORTER,
            opcode: 'lineOffsetX',
            text: 'Pixy line offset X'
          },

          // --- Mode select ---
          {
            blockType: Scratch.BlockType.COMMAND,
            opcode: 'selectMode',
            text: 'Pixy use program [MODE]',
            arguments: {
              MODE: {
                type: Scratch.ArgumentType.STRING,
                menu: 'modeMenu',
                defaultValue: 'color-connected-components'
              }
            }
          },

          // --- Status ---
          {
            blockType: Scratch.BlockType.BOOLEAN,
            opcode: 'isConnected',
            text: 'Pixy preview connected?'
          }
        ],
        menus: {
          attrMenu: {
            acceptReporters: true,
            items: [
              { text: 'x', value: 'x' },
              { text: 'y', value: 'y' },
              { text: 'width', value: 'w' },
              { text: 'height', value: 'h' }
            ]
          },
          modeMenu: {
            acceptReporters: true,
            items: [
              { text: 'color-connected-components', value: 'ccc' },
              { text: 'line-tracking', value: 'line' }
            ]
          }
        }
      };
    }

    // ------------------------ Live preview plumbing ------------------------
    _connectWS() {
      try {
        const ws = new WebSocket(this._wsURL);
        this._ws = ws;

        ws.addEventListener('open', () => {
          this._connected = true;
          this._send({ type: 'set_mode', mode: this._mode });
        });

        ws.addEventListener('message', (evt) => {
          try {
            const msg = JSON.parse(evt.data);
            if (msg.type === 'frame') {
              this._blocks = msg.blocks || [];
              this._line = msg.line || null;
            }
          } catch (e) {}
        });

        ws.addEventListener('close', () => {
          this._connected = false;
          this._ws = null;
          // Retry occasionally; harmless if bridge isn't running.
          setTimeout(() => this._connectWS(), 2000);
        });
      } catch (e) {
        setTimeout(() => this._connectWS(), 3000);
      }
    }

    _send(obj) {
      if (this._ws && this._connected) {
        this._ws.send(JSON.stringify(obj));
      }
    }

    // ------------------------ Block implementations ------------------------
    numBlocks() {
      return this._blocks.length || 0;
    }

    getNthAttr({ N, ATTR }) {
      const n = Math.max(1, Cast.toNumber(N)) - 1;
      const b = (this._blocks[n] || null);
      if (!b) return 0;
      if (ATTR === 'x' || ATTR === 'y' || ATTR === 'w' || ATTR === 'h') {
        return Cast.toNumber(b[ATTR] || 0);
      }
      return 0;
    }

    getNthSignature({ N }) {
      const n = Math.max(1, Cast.toNumber(N)) - 1;
      const b = (this._blocks[n] || null);
      if (!b) return 0;
      return Cast.toNumber(b.sig || 0);
    }

    lineAngle() {
      return this._line ? Cast.toNumber(this._line.angle || 0) : 0;
    }

    lineOffsetX() {
      return this._line ? Cast.toNumber(this._line.offsetX || 0) : 0;
    }

    selectMode({ MODE }) {
      const m = (MODE === 'line' || MODE === 'line-tracking') ? 'line' : 'ccc';
      this._mode = m;
      this._send({ type: 'set_mode', mode: m });
    }

    isConnected() {
      return this._connected;
    }
  }

  // Register
  Scratch.extensions.register(new Pixy2Extension(Scratch.vm.runtime));
})();
