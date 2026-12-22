import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';

// Correct pattern (1.3.5): every field that asks for the user's own data names its purpose with
// an autocomplete token. How people heard about the shop is not personal data, so it needs none.
@Component({
  selector: 'app-signup-ok',
  imports: [FormsModule],
  template: `
    <form (ngSubmit)="save()">
      <label for="ok-email">Email address</label>
      <input id="ok-email" type="email" name="email" autocomplete="email" [(ngModel)]="email" />

      <label for="ok-name">Full name</label>
      <input id="ok-name" name="name" autocomplete="name" [(ngModel)]="name" />

      @if (askPhone) {
        <label for="ok-phone">Phone number</label>
        <input id="ok-phone" type="tel" name="phone" autocomplete="tel" [(ngModel)]="phone" />
      }

      <label for="ok-source">How did you hear about us?</label>
      <input id="ok-source" name="source" [(ngModel)]="source" />
      <button type="submit">Create account</button>
    </form>
  `,
})
export class SignupOkComponent {
  email = '';
  name = '';
  phone = '';
  source = '';
  askPhone = true;

  save() {
    console.log('saved', this.email);
  }
}
