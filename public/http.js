export function showFeedback(element, message, state = 'info') {
  element.textContent = message;
  element.dataset.state = state;
  element.hidden = !message;
}

export async function jsonRequest(path, method = 'GET', data, signal) {
  const response = await fetch(path, {
    method, signal,
    ...(data === undefined ? {} : {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }),
  });
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error ?? 'The request failed.');
    error.details = result;
    throw error;
  }
  return result;
}
