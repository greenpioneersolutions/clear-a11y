// A demo sign-in: any email and password "sign in" by setting a session cookie. No server.
const params = new URLSearchParams(location.search);
if (params.has('signed-out')) document.cookie = 'demo-session=; path=/; max-age=0';

const form = document.getElementById('sign-in');
const summary = document.getElementById('errors');

function showError(id, message) {
  const input = document.getElementById(id);
  const error = document.getElementById(`${id}-error`);
  input.setAttribute('aria-invalid', message ? 'true' : 'false');
  error.textContent = message;
  error.hidden = !message;
  return message;
}

form.addEventListener('submit', (event) => {
  event.preventDefault();
  const problems = [
    showError(
      'email',
      form.email.value.includes('@') ? '' : 'Enter your email address, like name@example.com.',
    ),
    showError('password', form.password.value ? '' : 'Enter your password.'),
  ].filter(Boolean);
  summary.textContent = problems.length ? `There is a problem: ${problems.join(' ')}` : '';
  if (problems.length) {
    form.querySelector('[aria-invalid="true"]').focus();
    return;
  }
  document.cookie = 'demo-session=signed-in; path=/; samesite=lax';
  location.assign('account.html');
});
