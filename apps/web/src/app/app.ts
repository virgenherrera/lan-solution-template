import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';

@Component({
  imports: [],
  selector: 'app-root',
  styleUrl: './app.css',
  templateUrl: './app.html',
})
export class App {
  private readonly http = inject(HttpClient);
  protected readonly status = signal('loading');

  constructor() {
    this.http.get<{ status: string }>('/api/health').subscribe({
      next: (body) => this.status.set(body.status),
      error: () => this.status.set('unreachable'),
    });
  }
}
