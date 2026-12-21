import { Component } from '@angular/core';

// Barrier (3.2.1): tabbing onto the link opens the size guide in a new window. The inline
// template's correct pattern opens the guide only when the link is activated.
@Component({
  selector: 'app-size-help',
  template: `
    <a href="/help/sizes" (focus)="openSizeGuide()">Read the size guide</a>
    <a href="/help/returns" (click)="openReturns($event)">Read the returns policy</a>
  `,
})
export class SizeHelpComponent {
  openSizeGuide() {
    window.open('/help/sizes', 'size-guide');
  }

  openReturns(event: Event) {
    event.preventDefault();
    window.open('/help/returns', 'returns');
  }
}
