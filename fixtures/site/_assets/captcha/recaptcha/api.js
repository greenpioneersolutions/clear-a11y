// Offline stand-in for a CAPTCHA provider's script (fixtures only, no network). It fills each
// provider-style container with a short note and the hidden response field the real script adds,
// so the page looks like one that embeds the widget. It draws no challenge and solves nothing.
for (const box of document.querySelectorAll('.g-recaptcha')) {
  const note = document.createElement('p');
  note.className = 'stub-note';
  note.textContent = 'Security check provided by a CAPTCHA service (offline stand-in).';
  box.append(note);
  const response = document.createElement('textarea');
  response.name = 'g-recaptcha-response';
  response.hidden = true;
  box.append(response);
}
