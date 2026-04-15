// change red light
console.log("sending request...");
fetch('/api/hue?resource=light&rid=d59e9bb8-6f91-4180-b39a-b95b307c479d', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(
    {
        "on": { "on": true },
        "dimming": { "brightness": 100 },
        "color": {
            "xy": {
            "x": 0.17,
            "y": 0.70
            }
        }
    }
  )
})
.then(res => res.json())
.then(data => console.log("response:", data))
.catch(err => console.error("error:", err));
// .catch((err) => {
//   console.error("FULL ERROR:", err);
//   res.status(500).json({
//     error: err.message,
//     stack: err.stack
//   });
// });
// .catch (err) {
//   console.error("FULL ERROR:", err);
//   res.status(500).json({
//     error: err.message,
//     stack: err.stack
//   });
// }