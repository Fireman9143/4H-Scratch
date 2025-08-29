# pixy2_bridge.py
# Local WebSocket server that streams Pixy2 CCC blocks and Line features to Scratch.

import asyncio
import json
import signal
import sys
import time

import websockets

try:
    import pixy
    from pixy import CCC, Line, PixyError
except Exception as e:
    print("ERROR: Could not import pypixy2 (pixy). Did you install pypixy2?", e)
    sys.exit(1)

HOST = '127.0.0.1'
PORT = 8077

class PixyService:
    def __init__(self):
        self.mode = 'ccc'   # 'ccc' or 'line'

    def init(self):
        pixy.init()  # initialize USB connection
        # Enable both programs so we can switch quickly
        self.ccc = CCC()
        self.line = Line()
        # Configure defaults
        self.ccc.blocks = []   # will be filled by get_blocks()
        self.line.get_all_features()

    def set_mode(self, mode: str):
        self.mode = 'line' if mode == 'line' else 'ccc'

    def read_frame(self):
        """
        Returns a dict like:
        { "blocks":[{"sig":1,"x":157,"y":120,"w":45,"h":30}, ...],
          "line":{"angle":-12.3,"offsetX":-18,"x0":..., "y0":..., "x1":..., "y1":...}
        }
        Missing keys imply feature not available in current mode.
        """
        out = {}

        if self.mode == 'ccc':
            try:
                count = self.ccc.get_blocks()  # returns number of blocks updated
            except PixyError:
                count = 0
            blocks = []
            # cap to first 8 for efficiency
            for i in range(min(len(self.ccc.blocks), 8)):
                b = self.ccc.blocks[i]
                blocks.append({
                    "sig": int(b.m_signature),
                    "x": int(b.m_x),
                    "y": int(b.m_y),
                    "w": int(b.m_width),
                    "h": int(b.m_height)
                })
            out["blocks"] = blocks

        else:
            # line-tracking mode
            try:
                self.line.get_main_features(Line.FEATURE_ALL)
            except PixyError:
                pass

            # Main line (vector) if available
            vec = self.line.m_main_vector
            if vec:
                x0 = int(vec.m_x0)
                y0 = int(vec.m_y0)
                x1 = int(vec.m_x1)
                y1 = int(vec.m_y1)

                # Angle in degrees: simple atan2 from end points
                import math
                angle = math.degrees(math.atan2(y1 - y0, x1 - x0))
                # Offset from center (assuming 316x208 default frame)
                offsetX = int(((x0 + x1) // 2) - 160)

                out["line"] = {
                    "angle": float(angle),
                    "offsetX": int(offsetX),
                    "x0": x0, "y0": y0, "x1": x1, "y1": y1
                }

        return out


async def client_handler(websocket, path, pixySvc: PixyService):
    print("Client connected")
    try:
        # consumer / producer tasks
        async def consumer():
            async for msg in websocket:
                try:
                    data = json.loads(msg)
                except Exception:
                    continue
                if data.get("type") == "set_mode":
                    pixySvc.set_mode(data.get("mode", "ccc"))

        async def producer():
            # ~20 FPS
            while True:
                frame = pixySvc.read_frame()
                await websocket.send(json.dumps({"type": "frame", **frame}))
                await asyncio.sleep(0.05)

        await asyncio.gather(consumer(), producer())

    except websockets.ConnectionClosed:
        print("Client disconnected")
    except Exception as e:
        print("Client error:", e)


async def main():
    pixySvc = PixyService()
    pixySvc.init()

    print(f"Starting WebSocket server on ws://{HOST}:{PORT}")
    async with websockets.serve(lambda ws, p: client_handler(ws, p, pixySvc), HOST, PORT, max_size=2**20):
        # stay alive until interrupted
        stop = asyncio.Future()

        def _stop(*_):
            if not stop.done():
                stop.set_result(True)

        for s in (signal.SIGINT, signal.SIGTERM):
            signal.signal(s, _stop)

        await stop

if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        pass
