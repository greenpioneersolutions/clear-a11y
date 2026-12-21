import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

// Correct pattern: the select only remembers the choice; the Go button loads the store.
@Component({
  selector: 'app-store-jump-ok',
  templateUrl: './store-jump-ok.component.html',
})
export class StoreJumpOkComponent {
  private router = inject(Router);
  store = 'london';

  remember(store: string) {
    this.store = store;
  }

  go(event: Event) {
    event.preventDefault();
    this.router.navigate(['/stores', this.store]);
  }
}
