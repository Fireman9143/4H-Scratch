// uploader-server.js
// Tiny HTTP server to upload Python to EV3 over SSH and run it.
// For ev3dev: ensure SSH is enabled; default user often 'robot' (set your own).
const express = require('express');
const cors = require('cors');
const { Client } = require('ssh2');

const app = express();
app.use(cors()); // allow from your TurboWarp origin
app.use(express.json({limit: '5mb'}));

app.post('/upload', (req, res) => {
  const { host, username, password, path: remotePath, code, runtime } = req.body;
  if (!host || !username || !password || !remotePath || !code) {
    return res.status(400).json({error: 'missing fields'});
  }

  const conn = new Client();
  conn.on('ready', () => {
    conn.sftp((err, sftp) => {
      if (err) {
        conn.end();
        return res.status(500).json({error: 'sftp failed'});
      }
      sftp.writeFile(remotePath, Buffer.from(code, 'utf8'), (err2) => {
        if (err2) {
          conn.end();
          return res.status(500).json({error: 'write failed'});
        }
        // Choose command based on runtime
        // ev3dev: python3 program.py
        // pybricks: pybricks-micropython program.py   (if installed on the brick)
        const cmd = (runtime === 'pybricks')
          ? `pybricks-micropython ${remotePath}`
          : `python3 ${remotePath}`;

        conn.exec(cmd, (err3, stream) => {
          if (err3) {
            conn.end();
            return res.status(500).json({error: 'exec failed'});
          }
          let stdout = '', stderr = '';
          stream.on('close', (code, signal) => {
            conn.end();
            res.json({ok: true, code, stdout, stderr});
          }).on('data', d => stdout += d.toString())
            .stderr.on('data', d => stderr += d.toString());
        });
      });
    });
  }).connect({ host, username, password });
});

const PORT = 8787;
app.listen(PORT, () => console.log(`Uploader listening on http://localhost:${PORT}`));
/*
CHATGPT says to do this next
npm init -y
npm i express cors ssh2
node uploader-server.js
*/