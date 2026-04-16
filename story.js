document.getElementById('story-x').addEventListener('click', () => {
  triggerScene('x');
});

document.getElementById('story-y').addEventListener('click', () => {
  triggerScene('y');
});

async function triggerScene(scene) {
  try {
    await fetch(`/api/scene?type=${scene}`, {
      method: 'POST'
    });
  } catch (err) {
    console.error(err);
  }
}