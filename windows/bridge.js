// Match the asynchronous storage contract used by the desktop UI.
window.WsStorage = (() => {
  let sequence = 0;
  const pending = new Map();
  window.chrome.webview.addEventListener("message", ({data}) => {
    const reply = pending.get(data.id);
    if (!reply) return;
    pending.delete(data.id);
    if (data.error) reply.reject(new Error(data.error));
    else reply.resolve(data.value);
  });
  return {
    call(json) {
      return new Promise((resolve, reject) => {
        const id = ++sequence;
        pending.set(id, {resolve, reject});
        try {
          window.chrome.webview.postMessage({id, ...JSON.parse(json)});
        } catch (error) {
          pending.delete(id);
          reject(error);
        }
      });
    }
  };
})();
