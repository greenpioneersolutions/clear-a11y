import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';

// Barriers (1.3.5): an inline template whose fields ask for the user's own data with no
// autocomplete token, and a token that names another purpose than its label (F107).
@Component({
  selector: 'app-signup',
  imports: [FormsModule],
  template: `
    <form (ngSubmit)="save()">
      <label for="signup-email">Email address</label>
      <input id="signup-email" type="email" name="email" [(ngModel)]="email" />

      <label for="signup-name">Full name</label>
      <input id="signup-name" name="name" [(ngModel)]="name" />

      @if (askPhone) {
        <label for="signup-phone">Phone number</label>
        <input id="signup-phone" name="phone" autocomplete="email" [(ngModel)]="phone" />
      }
      <button type="submit">Create account</button>
    </form>
  `,
})
export class SignupComponent {
  email = '';
  name = '';
  phone = '';
  askPhone = true;

  save() {
    console.log('saved', this.email);
  }
}
