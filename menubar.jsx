import React from 'react';
import generatePython from '../../lib/ev3py/generator';

function uploadToEV3(vm, opts) {
  const projectJSON = vm.toJSON(); // TurboWarp exposes this on the VM prop
  const py = generatePython(projectJSON, { runtime: opts.runtime }); // 'pybricks' or 'ev3dev'
  return fetch('http://localhost:8787/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      host: opts.host,
      username: opts.username,
      password: opts.password,
      path: opts.remotePath || '/home/robot/main.py',
      code: py,
      runtime: opts.runtime
    })
  }).then(r => r.json());
}

// ... inside the MenuBar component render() next to other buttons:
<button
  className="menu-bar_upload-ev3-button"
  onClick={async () => {
    try {
      const host = window.prompt('EV3 host/IP (ev3dev):', '192.168.2.3');
      const username = window.prompt('Username:', 'robot');
      const password = window.prompt('Password:', '');
      const runtime = window.prompt('Runtime (pybricks/ev3dev):', 'ev3dev') || 'ev3dev';
      const res = await uploadToEV3(this.props.vm, { host, username, password, runtime });
      if (res.error) alert('Upload failed: ' + res.error);
      else alert('Uploaded and executed. Exit code: ' + res.code);
    } catch (e) {
      alert('Error: ' + e.message);
    }
  }}
>
  Download to EV3
</button>
/*
CHATGPT says do this next
npm install
npm start
*/