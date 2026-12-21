import { Component, inject } from '@angular/core';
import { Title } from '@angular/platform-browser';

@Component({
  selector: 'app-support',
  template: '<main><h1>Support</h1></main>',
})
export class SupportComponent {
  constructor() {
    // The component sets its own title with Angular's Title service.
    inject(Title).setTitle('Support | Sample shop');
  }
}
