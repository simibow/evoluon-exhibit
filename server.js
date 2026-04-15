const express = require('express');
// const fetch = require('node-fetch');
const https = require('https');
const path = require('path');

const app = express();
const PORT = 3000;

// ================= Hue config =========================
const HUE_IP  = '192.168.188.23';
const HUE_KEY = '4YihVuvbedas4IbQo5MIQN4z0ea8plPKLWQH35YC';
// ======================================================

app.use(express.json());
app.use(express.static(__dirname));
const agent = new https.Agent({ rejectUnauthorized: false });

function hueRequest(method, path, body) {
  return new Promise((resolve, reject) => {
    const bodyStr = body ? JSON.stringify(body) : null;
    const options = {
      hostname: HUE_IP,
      path,
      method,
      rejectUnauthorized: false,
      headers: {
        'hue-application-key': HUE_KEY,
        'Content-Type': 'application/json',
        ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {})
      }
    };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on('error', reject);
    if (bodyStr) req.write(bodyStr);
    req.end();
  });
}

app.get('/api/hue', async (req, res) => {
  const { resource, rid } = req.query;
  if (!resource || !rid) return res.status(400).json({ error: 'Missing resource or rid' });
  try {
    const { status, body } = await hueRequest('GET', `/clip/v2/resource/${resource}/${rid}`);
    res.status(status).json(body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/hue', async (req, res) => {
  const { resource, rid } = req.query;
  if (!resource || !rid) return res.status(400).json({ error: 'Missing resource or rid' });
  try {
    const { status, body } = await hueRequest('PUT', `/clip/v2/resource/${resource}/${rid}`, req.body);
    res.status(status).json(body);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\nHue Dashboard running\nOpen http://localhost:${PORT}\n`);
});

// Proxy endpoint — frontend calls /api/hue?resource=motion&rid=xxxx
// app.get('/api/hue', async (req, res) => {
//   const { resource, rid } = req.query;

//   if (!resource || !rid) {
//     return res.status(400).json({ error: 'Missing resource or rid' });
//   }

//   const url = `https://${HUE_IP}/clip/v2/resource/${resource}/${rid}`;

//   try {
//     const response = await fetch(url, {
//       headers: { 'hue-application-key': HUE_KEY },
//       agent,
//     });

//     if (!response.ok) {
//       return res.status(response.status).json({ error: `Bridge returned ${response.status}` });
//     }

//     const data = await response.json();
//     res.json(data);
//     // console.log("Received data: ", data);
//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// app.put('/api/hue', async (req, res) => {
//   const { resource, rid } = req.query;

//   if (!resource || !rid) {
//     return res.status(400).json({ error: 'Missing resource or rid' });
//   }

//   const url = `https://${HUE_IP}/clip/v2/resource/${resource}/${rid}`;

//   try {
//     const response = await fetch(url, {
//       method: 'PUT',
//       headers: {
//         'hue-application-key': HUE_KEY,
//         'Content-Type': 'application/json'
//       },
//       body: JSON.stringify(req.body),
//       agent,
//     });

//     const data = await response.json();
//     res.json(data);

//   } catch (err) {
//     res.status(500).json({ error: err.message });
//   }
// });

// app.listen(PORT, () => {
//   console.log('');
//   console.log('Hue Dashboard running');
//   console.log(`Open http://localhost:${PORT} in your browser`);
//   console.log('');
// });