import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

// Barrier (3.2.2): choosing a store loads its page at once (a "jump menu").
@Component({
  selector: 'app-store-jump',
  templateUrl: './store-jump.component.html',
})
export class StoreJumpComponent {
  private router = inject(Router);

  goToStore(store: string) {
    this.router.navigate(['/stores', store]);
  }
}
